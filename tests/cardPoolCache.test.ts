import { createFakeDb } from "./helpers/fakeDb";
import {
	CARD_POOL_ANNOUNCEMENT_CHECK_MS,
	getNextCardPoolRefreshAt,
	prepareCardPoolDataForDisplay,
	resolveCardPoolData,
	type CardPoolCacheData
} from "@/utilities/hsr/cardPoolCache";

const DATA_A: CardPoolCacheData = {
	cur_game_version: "4.0",
	avatar_card_pool_list: [{ id: "role-a" }],
	equip_card_pool_list: [{ id: "weapon-a" }]
};
const DATA_B: CardPoolCacheData = {
	cur_game_version: "4.1",
	avatar_card_pool_list: [{ id: "role-b" }],
	equip_card_pool_list: [{ id: "weapon-b" }]
};

const now = Date.parse("2026-08-14T00:00:00.000Z");

const KNOWN_TIMED_DATA: CardPoolCacheData = {
	cur_game_version: "4.0",
	avatar_card_pool_list: [
		{
			id: "known-role",
			time_info: {
				now: String(now / 1000),
				start_ts: String((now + 7 * 24 * 60 * 60 * 1000) / 1000),
				end_ts: String((now + 28 * 24 * 60 * 60 * 1000) / 1000)
			}
		}
	],
	equip_card_pool_list: []
};

describe("card pool shared cache", () => {
	it("reads legacy locale keys but writes only canonical isolated keys", async () => {
		const db = createFakeDb({
			hsrCardPoolCache: {
				"zh-cn": { fetchedAt: now - 1_000, data: DATA_A }
			}
		});
		const cached = await resolveCardPoolData({ db, lang: "zh-CN", now, fetcher: jest.fn() });
		expect(cached.data).toEqual(DATA_A);

		await resolveCardPoolData({
			db,
			lang: "zh-TW",
			now,
			hasAuthenticatedAccount: true,
			fetcher: jest.fn().mockResolvedValue(DATA_B)
		});
		expect(await db.get("hsrCardPoolCache.tw.data")).toEqual(DATA_B);
		expect(await db.get("hsrCardPoolCache.cn.data")).not.toEqual(DATA_B);
	});

	it("serves a fresh shared cache without an account or network request", async () => {
		const db = createFakeDb({
			hsrCardPoolCache: {
				"zh-tw": { fetchedAt: now - 1_000, data: DATA_A }
			}
		});
		const fetcher = jest.fn();

		const result = await resolveCardPoolData({
			db,
			lang: "zh-TW",
			now,
			fetcher
		});

		expect(result).toEqual({ data: DATA_A, source: "fresh-cache" });
		expect(fetcher).not.toHaveBeenCalled();
	});

	it("keeps known timed pools cached past the announcement check interval", async () => {
		const db = createFakeDb({
			hsrCardPoolCache: {
				en: {
					fetchedAt: now - CARD_POOL_ANNOUNCEMENT_CHECK_MS - 1,
					nextAnnouncementCheckAt: now + CARD_POOL_ANNOUNCEMENT_CHECK_MS,
					nextScheduleBoundaryAt: now + 7 * 24 * 60 * 60 * 1000,
					data: KNOWN_TIMED_DATA
				}
			}
		});
		const fetcher = jest.fn();

		const result = await resolveCardPoolData({
			db,
			lang: "en",
			now,
			hasAuthenticatedAccount: true,
			fetcher
		});

		expect(result).toEqual({ data: KNOWN_TIMED_DATA, source: "fresh-cache" });
		expect(fetcher).not.toHaveBeenCalled();
	});

	it("refreshes when the unknown-announcement check is due", async () => {
		const db = createFakeDb({
			hsrCardPoolCache: {
				en: {
					fetchedAt: now - CARD_POOL_ANNOUNCEMENT_CHECK_MS - 1,
					nextAnnouncementCheckAt: now - 1,
					nextScheduleBoundaryAt: now + 7 * 24 * 60 * 60 * 1000,
					data: KNOWN_TIMED_DATA
				}
			}
		});
		const fetcher = jest.fn().mockResolvedValue(DATA_B);

		const result = await resolveCardPoolData({
			db,
			lang: "en",
			now,
			hasAuthenticatedAccount: true,
			fetcher
		});

		expect(result).toEqual({ data: DATA_B, source: "network" });
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

	it("derives the next refresh from known start/end boundaries and announcement checks", () => {
		expect(getNextCardPoolRefreshAt(KNOWN_TIMED_DATA, now)).toEqual({
			nextAnnouncementCheckAt: now + CARD_POOL_ANNOUNCEMENT_CHECK_MS,
			nextScheduleBoundaryAt: now + 7 * 24 * 60 * 60 * 1000
		});
	});

	it("refreshes an expired cache when an authenticated account is available", async () => {
		const db = createFakeDb({
			hsrCardPoolCache: {
				en: { fetchedAt: now - CARD_POOL_ANNOUNCEMENT_CHECK_MS - 1, data: DATA_A }
			}
		});
		const fetcher = jest.fn().mockResolvedValue(DATA_B);

		const result = await resolveCardPoolData({
			db,
			lang: "en",
			now,
			hasAuthenticatedAccount: true,
			fetcher
		});

		expect(result).toEqual({ data: DATA_B, source: "network" });
		expect(fetcher).toHaveBeenCalledTimes(1);
		expect(await db.get("hsrCardPoolCache.en")).toEqual({
			fetchedAt: now,
			nextAnnouncementCheckAt: now + CARD_POOL_ANNOUNCEMENT_CHECK_MS,
			nextScheduleBoundaryAt: null,
			data: DATA_B
		});
	});

	it("serves stale shared data to an unauthenticated user", async () => {
		const db = createFakeDb({
			hsrCardPoolCache: {
				en: { fetchedAt: now - CARD_POOL_ANNOUNCEMENT_CHECK_MS - 1, data: DATA_A }
			}
		});
		const fetcher = jest.fn();

		const result = await resolveCardPoolData({ db, lang: "en", now, fetcher });

		expect(result).toEqual({ data: DATA_A, source: "stale-cache" });
		expect(fetcher).not.toHaveBeenCalled();
	});

	it("falls back to stale data when refreshing fails", async () => {
		const db = createFakeDb({
			hsrCardPoolCache: {
				en: { fetchedAt: now - CARD_POOL_ANNOUNCEMENT_CHECK_MS - 1, data: DATA_A }
			}
		});
		const fetcher = jest.fn().mockRejectedValue(new Error("temporary outage"));

		const result = await resolveCardPoolData({
			db,
			lang: "en",
			now,
			hasAuthenticatedAccount: true,
			fetcher
		});

		expect(result).toEqual({ data: DATA_A, source: "stale-cache" });
	});

	it("requires the first successful authenticated fetch before public viewing", async () => {
		const db = createFakeDb();
		await expect(
			resolveCardPoolData({ db, lang: "en", now, fetcher: jest.fn() })
		).rejects.toThrow("尚無可用的卡池快取");
	});

	it("updates cached time metadata for rendering without mutating the cache", () => {
		const cached = {
			cur_game_version: "4.0",
			avatar_card_pool_list: [
				{ id: "role", time_info: { now: "1", start_ts: "2", end_ts: "3" } }
			],
			equip_card_pool_list: [
				{ id: "weapon", time_info: { now: "1", start_ts: "2", end_ts: "3" } }
			]
		} as CardPoolCacheData;

		const display = prepareCardPoolDataForDisplay(cached, 2_000);

		expect((display.avatar_card_pool_list[0] as any).time_info.now).toBe("2");
		expect((display.equip_card_pool_list[0] as any).time_info.now).toBe("2");
		expect((cached.avatar_card_pool_list[0] as any).time_info.now).toBe("1");
	});

	it("persists only public card-pool data and never account credentials", async () => {
		const db = createFakeDb();
		await resolveCardPoolData({
			db,
			lang: "en",
			now,
			hasAuthenticatedAccount: true,
			fetcher: jest.fn().mockResolvedValue(DATA_A)
		});

		const serialized = JSON.stringify(db._dump());
		expect(serialized).not.toContain("cookie");
		expect(serialized).not.toContain("uid");
		expect(serialized).toContain("role-a");
	});
});

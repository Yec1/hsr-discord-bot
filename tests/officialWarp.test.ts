jest.mock("@/index.js", () => ({
	database: {
		all: jest.fn(),
		get: jest.fn(),
		set: jest.fn()
	}
}));
jest.mock("@/utilities/index.js", () => ({
	autoRefreshCookie: jest.fn()
}));
jest.mock("@/utilities/core/logger.js", () => ({
	__esModule: true,
	default: class {
		info = jest.fn();
		error = jest.fn();
	}
}));

import {
	clearOfficialSessionCookies,
	mergeCookieValues,
	mergeOfficialWarpStore,
	OFFICIAL_WARP_POOL_ORDER,
	type OfficialWarpPool,
	type OfficialWarpSnapshot,
	type OfficialWarpStore
} from "@/utilities/hsr/officialWarp.js";
import {
	calculateOfficialWarpStatistics,
	formatPoolVersion,
	getOfficialWarpBannerMenuPage,
	paginateOfficialWarpRecords,
	paginateOverviewRecords,
	renderOfficialWarpCard
} from "@/utilities/canvas/officialWarpCard.js";
import { loadImage } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const emptyPool = () => ({ versionId: "4.5", currentPity: 0, records: [] });

function snapshot(
	observedAt: string,
	options: {
		pool?: OfficialWarpPool;
		id?: string;
		count?: number;
		pity?: number;
		cardTotal?: number;
	} = {}
): OfficialWarpSnapshot {
	const pool = options.pool ?? "character";
	const pools = Object.fromEntries(
		OFFICIAL_WARP_POOL_ORDER.map(key => [key, emptyPool()])
	) as unknown as OfficialWarpSnapshot["pools"];
	pools[pool] = {
		versionId: "4.5",
		currentPity: options.pity ?? 0,
		records: options.id
			? [
					{
						sourceId: options.id,
						item: {
							itemId: options.id,
							name: options.id,
							icon: "",
							rarity: 5
						},
						gachaCount: options.count ?? 1,
						isUp: true
					}
				]
			: []
	};
	return {
		observedAt,
		pools,
		poolCards: [
			{
				gachaId: "banner-1",
				pool: "character",
				version: "4.5",
				poolName: "Banner",
				totalCount: options.cardTotal ?? 0,
				upCount: 1
			}
		]
	};
}

describe("official warp archive", () => {
	it("shows release versions without the v prefix or patch zero", () => {
		expect(formatPoolVersion("v4.5.0")).toBe("4.5");
		expect(formatPoolVersion("4.6")).toBe("4.6");
	});

	it("merges activity cookies without storing Set-Cookie attributes", () => {
		expect(
			mergeCookieValues("ltoken_v2=old; ltuid_v2=123", [
				"e_hkrpg_token=event-token; Path=/; HttpOnly",
				"ltoken_v2=new; Path=/"
			])
		).toBe("ltoken_v2=new; ltuid_v2=123; e_hkrpg_token=event-token");
		expect(
			clearOfficialSessionCookies(
				"ltoken_v2=ok; e_hkrpg_token=old; e_lrsag=old; SERVERID=old; _HYVUUID=random"
			)
		).toBe("ltoken_v2=ok");
	});

	it("deduplicates stable IDs, preserves expired records, and rejects stale snapshots", () => {
		let store = mergeOfficialWarpStore(
			null,
			snapshot("2026-08-26T00:00:00.000Z", {
				id: "old-five",
				count: 70,
				cardTotal: 70
			}),
			"background"
		);
		store = mergeOfficialWarpStore(
			store,
			snapshot("2026-08-27T00:00:00.000Z", {
				id: "new-five",
				count: 20,
				pity: 12,
				cardTotal: 102
			}),
			"command"
		);
		expect(
			store.pools.character.records.map(record => record.sourceId)
		).toEqual(["new-five", "old-five"]);
		expect(store.poolCards).toHaveLength(1);
		expect(store.poolCards[0]?.totalCount).toBe(102);

		store = mergeOfficialWarpStore(
			store,
			snapshot("2026-08-26T12:00:00.000Z", {
				id: "new-five",
				count: 99,
				pity: 88,
				cardTotal: 1
			}),
			"background"
		);
		expect(store.pools.character.currentPity).toBe(12);
		expect(store.pools.character.records[0]?.gachaCount).toBe(20);
		expect(store.poolCards[0]?.totalCount).toBe(102);
	});

	it("builds bounded overview pages without dropping or duplicating records", () => {
		const store = mergeOfficialWarpStore(
			null,
			snapshot("2026-08-26T00:00:00.000Z"),
			"command"
		) as OfficialWarpStore;
		let id = 0;
		for (const pool of OFFICIAL_WARP_POOL_ORDER.slice(0, 4)) {
			store.pools[pool].records = Array.from({ length: 7 }, () => ({
				sourceId: `record-${id++}`,
				item: { itemId: "5", name: "Five", icon: "", rarity: 5 },
				gachaCount: 50,
				isUp: false,
				firstSeenAt: store.archiveStartedAt,
				lastSeenAt: store.lastFullSyncAt
			}));
		}
		const pages = paginateOverviewRecords(store);
		const ids = pages.flatMap(page =>
			page.flatMap(section =>
				section.entries.flatMap(entry =>
					entry.kind === "record" ? [entry.record.sourceId] : []
				)
			)
		);
		expect(
			pages.every(
				page =>
					page.reduce(
						(sum, section) => sum + section.entries.length,
						0
					) <= 15
			)
		).toBe(true);
		expect(ids).toHaveLength(28);
		expect(new Set(ids).size).toBe(28);
		expect(pages[0]!.map(section => section.pool)).toEqual(
			expect.arrayContaining([
				"character",
				"lightCone",
				"collabCharacter",
				"collabLightCone"
			])
		);
	});

	it("filters category pages without leaking records from other pools", () => {
		const store = mergeOfficialWarpStore(
			null,
			snapshot("2026-08-26T00:00:00.000Z"),
			"command"
		);
		for (const pool of ["character", "lightCone"] as const) {
			store.pools[pool].records = [
				{
					sourceId: pool,
					item: { itemId: pool, name: pool, icon: "", rarity: 5 },
					gachaCount: 40,
					isUp: true,
					firstSeenAt: store.archiveStartedAt,
					lastSeenAt: store.lastFullSyncAt
				}
			];
		}
		const ids = paginateOfficialWarpRecords(store, "lightCone").flatMap(
			page =>
				page.flatMap(section =>
					section.entries.flatMap(entry =>
						entry.kind === "record" ? [entry.record.sourceId] : []
					)
				)
		);
		expect(ids).toEqual(["lightCone"]);
	});

	it.each([
		[24, [24]],
		[25, [24, 1]],
		[48, [24, 24]],
		[49, [24, 23, 2]]
	])("paginates %i banner choices within Discord limits", (count, sizes) => {
		const store = mergeOfficialWarpStore(
			null,
			snapshot("2026-08-26T00:00:00.000Z"),
			"command"
		);
		store.poolCards = Array.from({ length: count }, (_, index) => ({
			gachaId: `banner-${index}`,
			pool: "character" as const,
			version: `4.${index}`,
			poolName: `Banner ${index}`,
			totalCount: index,
			upCount: 0,
			firstSeenAt: store.archiveStartedAt,
			lastSeenAt: store.lastFullSyncAt
		}));
		const first = getOfficialWarpBannerMenuPage(store, "character", 1);
		expect(first.pageCount).toBe(sizes.length);
		expect(
			sizes.map(
				(_, index) =>
					getOfficialWarpBannerMenuPage(store, "character", index + 1)
						.cards.length
			)
		).toEqual(sizes);
		expect(first.hasPrevious).toBe(false);
		expect(first.hasNext).toBe(sizes.length > 1);
		const last = getOfficialWarpBannerMenuPage(
			store,
			"character",
			sizes.length
		);
		expect(last.hasNext).toBe(false);
		expect(last.hasPrevious).toBe(sizes.length > 1);
	});

	it("calculates totals, averages, and inferred non-guaranteed UP wins", () => {
		const store = mergeOfficialWarpStore(
			null,
			snapshot("2026-08-26T00:00:00.000Z"),
			"command"
		);
		store.pools.character.currentPity = 12;
		store.pools.character.records = [
			["guaranteed-2", 50, true],
			["loss-2", 70, false],
			["win", 30, true],
			["guaranteed-1", 60, true],
			["loss-1", 80, false],
			["oldest-unknown", 40, true]
		].map(([sourceId, gachaCount, isUp]) => ({
			sourceId: String(sourceId),
			item: {
				itemId: String(sourceId),
				name: "Five",
				icon: "",
				rarity: 5
			},
			gachaCount: Number(gachaCount),
			isUp: Boolean(isUp),
			firstSeenAt: store.archiveStartedAt,
			lastSeenAt: store.lastFullSyncAt
		}));
		const stats = calculateOfficialWarpStatistics(store, "character");
		expect(stats.totalPulls).toBe(342);
		expect(stats.upAttempts).toBe(3);
		expect(stats.upWins).toBe(1);
		expect(stats.upRate).toBeCloseTo(33.333, 2);
		expect(stats.averageUp).toBe(82.5);
		expect(stats.averageFiveStar).toBe(55);
		store.pools.standard.records = [
			{
				sourceId: "standard-loss",
				item: {
					itemId: "standard-loss",
					name: "Standard Five",
					icon: "",
					rarity: 5
				},
				gachaCount: 99,
				isUp: false,
				firstSeenAt: store.archiveStartedAt,
				lastSeenAt: store.lastFullSyncAt
			}
		];
		const overview = calculateOfficialWarpStatistics(store, "overview");
		expect(overview.totalPulls).toBe(342);
		expect(overview.averageUp).toBe(82.5);
		const empty = calculateOfficialWarpStatistics(store, "lightCone");
		expect(empty.upRate).toBeNull();
		expect(empty.averageUp).toBeNull();
		expect(empty.averageFiveStar).toBeNull();
	});

	it("separates recent records by the actual banner totals", () => {
		const store = mergeOfficialWarpStore(
			null,
			snapshot("2026-08-26T00:00:00.000Z"),
			"command"
		);
		store.poolCards = [
			["current", "4.5.0", "Current", 42],
			["previous", "4.4.0", "Previous", 90],
			["older", "4.3.0", "Older", 150]
		].map(([gachaId, version, poolName, totalCount]) => ({
			gachaId: String(gachaId),
			pool: "character" as const,
			version: String(version),
			poolName: String(poolName),
			totalCount: Number(totalCount),
			upCount: 0,
			firstSeenAt: store.archiveStartedAt,
			lastSeenAt: store.lastFullSyncAt
		}));
		store.pools.character.currentPity = 45;
		store.pools.character.records = [
			["newest", 26],
			["second", 76],
			["third", 75]
		].map(([sourceId, gachaCount]) => ({
			sourceId: String(sourceId),
			item: { itemId: "5", name: "Five", icon: "", rarity: 5 },
			gachaCount: Number(gachaCount),
			isUp: true,
			firstSeenAt: store.archiveStartedAt,
			lastSeenAt: store.lastFullSyncAt
		}));

		const sections = paginateOverviewRecords(store).flat();
		expect(
			sections.map(section => [
				section.card?.gachaId,
				section.entries.map(entry =>
					entry.kind === "record"
						? entry.record.sourceId
						: `pity:${entry.count}`
				)
			])
		).toEqual([
			["current", ["pity:45"]],
			["previous", ["newest", "second"]],
			["older", ["third"]]
		]);
		const previous = calculateOfficialWarpStatistics(
			store,
			"banner:character:previous"
		);
		expect(previous.totalPulls).toBe(90);
		expect(previous.averageFiveStar).toBe(51);
	});

	it("renders the readable 1280x1040 overview, category, and banner cards", async () => {
		const store = mergeOfficialWarpStore(
			null,
			snapshot("2026-08-26T00:00:00.000Z"),
			"command"
		);
		const portraits = ["1001.png", "1002.png", "1003.png", "1004.png"];
		store.poolCards = Array.from({ length: 6 }, (_, index) => ({
			gachaId: `banner-${index}`,
			pool: index % 2 ? "lightCone" : "character",
			version: `${4 - Math.floor(index / 4)}.${5 - (index % 4)}`,
			poolName: ["晴音和鳴", "銘心之萃", "光映千翎", "我身即刃"][
				index % 4
			]!,
			totalCount: 20 + index * 17,
			upCount: index % 3,
			upItem: {
				itemId: `${index}`,
				name: `角色 ${index}`,
				icon: join(
					process.cwd(),
					"src/assets/image/character_portrait",
					portraits[index % portraits.length]!
				),
				bigIcon: join(
					process.cwd(),
					"src/assets/image/character_portrait",
					portraits[index % portraits.length]!
				),
				rarity: 5
			},
			firstSeenAt: store.archiveStartedAt,
			lastSeenAt: store.lastFullSyncAt
		}));
		let recordId = 0;
		for (const pool of OFFICIAL_WARP_POOL_ORDER.slice(0, 3)) {
			store.pools[pool].records = Array.from(
				{ length: 4 },
				(_, index) => ({
					sourceId: `preview-${recordId++}`,
					item: {
						itemId: `${recordId}`,
						name: ["火花", "爻光", "雲璃", "瓦爾特"][index]!,
						icon: join(
							process.cwd(),
							"src/assets/image/character_portrait",
							portraits[index]!
						),
						rarity: 5
					},
					gachaCount: [26, 76, 75, 80][index]!,
					isUp: index !== 3,
					firstSeenAt: store.archiveStartedAt,
					lastSeenAt: store.lastFullSyncAt
				})
			);
		}
		const rendered = await renderOfficialWarpCard({
			store,
			uid: "800000001",
			nickname: "Trailblazer",
			view: "overview",
			page: 1,
			locale: "tw"
		});
		expect(rendered.buffer.length).toBeGreaterThan(10_000);
		const overviewImage = await loadImage(rendered.buffer);
		expect([overviewImage.width, overviewImage.height]).toEqual([
			1280, 1040
		]);
		if (process.env.RENDER_OFFICIAL_WARP_PREVIEW) {
			writeFileSync(
				process.env.RENDER_OFFICIAL_WARP_PREVIEW,
				rendered.buffer
			);
		}
		const single = await renderOfficialWarpCard({
			store,
			uid: "800000001",
			nickname: "Trailblazer",
			view: "character",
			page: 1,
			locale: "tw"
		});
		expect(single.buffer.length).toBeGreaterThan(10_000);
		if (process.env.RENDER_OFFICIAL_WARP_SINGLE_PREVIEW) {
			writeFileSync(
				process.env.RENDER_OFFICIAL_WARP_SINGLE_PREVIEW,
				single.buffer
			);
		}
		const banner = await renderOfficialWarpCard({
			store,
			uid: "800000001",
			nickname: "Trailblazer",
			view: "banner:character:banner-0",
			page: 1,
			locale: "tw"
		});
		expect(banner.buffer.length).toBeGreaterThan(10_000);
		if (process.env.RENDER_OFFICIAL_WARP_BANNER_PREVIEW) {
			writeFileSync(
				process.env.RENDER_OFFICIAL_WARP_BANNER_PREVIEW,
				banner.buffer
			);
		}
	});
});

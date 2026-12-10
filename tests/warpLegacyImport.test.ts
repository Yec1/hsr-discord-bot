const state = new Map<string, any>();
jest.mock("@/index.js", () => ({
	database: {
		get: jest.fn(async (key: string) => state.get(key) ?? null),
		set: jest.fn(async (key: string, value: any) => state.set(key, value))
	}
}));
jest.mock("@/utilities/index.js", () => ({ getRandomColor: () => "#ffffff" }));
jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn() } }));

import axios from "axios";
import { warpLog } from "@/utilities/hsr/warp.js";

const PAGE = 20;
const counts: Record<string, number> = { "11": 45, "12": 20, "1": 3, "21": 0, "22": 0 };

function page(url: string) {
	const query = new URL(url).searchParams;
	const type = query.get("gacha_type")!;
	const endId = Number(query.get("end_id"));
	const ids = Array.from({ length: counts[type]! }, (_, i) => counts[type]! - i);
	const start = endId ? ids.indexOf(endId) + 1 : 0;
	return {
		retcode: 0,
		data: {
			list: ids.slice(start, start + PAGE).map(id => ({
				id,
				item_id: `${type}${id}`,
				name: "Item Name",
				item_type: "Character",
				time: `2026-01-01 00:00:${String(id % 60).padStart(2, "0")}`,
				rank_type: id % 10 === 0 ? "5" : "4"
			}))
		}
	};
}

it("imports every page once without a separate region probe per warp type", async () => {
	jest.useFakeTimers();
	jest.spyOn(console, "log").mockImplementation(() => {});
	const get = jest.mocked(axios.get);
	get.mockImplementation(async (url: string) => ({ data: page(url) }));
	const interaction = {
		user: { id: "user-1" },
		editReply: jest.fn(async () => undefined)
	};
	const running = warpLog(
		"https://example.com/?authkey_ver=1&authkey=abc&region=prod_official_asia",
		interaction,
		(key: string) => key
	);
	for (let i = 0; i < 40; i++) await jest.advanceTimersByTimeAsync(1000);
	const result = await running;
	jest.useRealTimers();

	const requested = get.mock.calls.map(call => {
		const query = new URL(call[0] as string).searchParams;
		expect(query.get("region")).toBe("prod_official_asia");
		return `${query.get("gacha_type")}:${query.get("end_id")}`;
	});
	// Pages until an empty page, once each: 45 -> 3+1, 20 -> 1+1, 3 -> 1+1, 0 -> 1.
	expect(requested).toHaveLength(4 + 2 + 2 + 1 + 1);
	expect(new Set(requested).size).toBe(requested.length);
	expect(result?.character.total).toBe(45);
	expect(result?.character.data).toHaveLength(4);
	expect(result?.light_cone.total).toBe(20);
	expect(result?.regular.total).toBe(3);
});

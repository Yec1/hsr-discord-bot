import { readFileSync } from "node:fs";
import { loadImage } from "@napi-rs/canvas";
import {
	renderSimulatorCard,
	composeOriginalResultCard,
	conversionRewards,
	GAME_RESULT_POSITIONS,
	GAME_RESULT_ANGLE
} from "../src/utilities/canvas/simulatorCard";
import { emptyPool } from "../src/utilities/hsr/simulator/engine";
import type {
	SimCatalog,
	SimResult,
	SimPull
} from "../src/utilities/hsr/simulator/types";

const catalog: SimCatalog = JSON.parse(
	readFileSync("src/assets/data/simulator/catalog.json", "utf8")
);
function fixture(ids: string[]): SimResult {
	return {
		requestId: "render-test",
		banner: catalog.banners[0]!,
		mode: "standard",
		state: emptyPool(),
		createdAt: 0,
		catalogUpdatedAt: catalog.updatedAt,
		pulls: ids.map((id, i) => ({
			item: catalog.items[id]!,
			new: i === 0,
			owned: i === 0 ? 1 : 2,
			up: false,
			pity: i + 1,
			starlight: i === 0 ? 0 : 8,
			eidolon: i !== 0
		}))
	};
}

test.each([
	["1102"],
	["23000"],
	[
		"1102",
		"20000",
		"20001",
		"20002",
		"20003",
		"1001",
		"20004",
		"20005",
		"20006",
		"20007"
	]
])(
	"renders saved results offline without mutating the settled result: %j",
	async (...ids) => {
		const result = fixture(ids);
		const before = JSON.stringify(result);
		const buffer = await renderSimulatorCard(result, "tw", true);
		const image = await loadImage(buffer);
		expect([image.width, image.height]).toEqual([1920, 1080]);
		expect(buffer.length).toBeGreaterThan(20000);
		expect(JSON.stringify(result)).toBe(before);
	}
);

test("missing artwork rejects instead of returning a blank fabricated card", async () => {
	const missing = {
		...catalog.items["1102"]!,
		id: "missing",
		portrait: "https://invalid.example/missing.png",
		icon: "https://invalid.example/icon.png"
	};
	await expect(composeOriginalResultCard(missing, true)).rejects.toThrow(
		"Missing character artwork"
	);
});

test("all ten card planes align with measured 2026 game screenshot edges", () => {
	const reference = JSON.parse(
		readFileSync("tests/fixtures/simulator/result-layout.json", "utf8")
	);
	const corners: Record<string, [number, number]> = {
		topLeft: [-240, -125.5],
		topRight: [240, -125.5],
		bottomLeft: [-240, 125.5],
		bottomRight: [240, 125.5]
	};
	for (const card of reference.cards) {
		const origin = GAME_RESULT_POSITIONS[card.slot]!;
		for (const [name, [x, y]] of Object.entries(corners)) {
			if (!card[name]) continue;
			const projected = [
				origin.x +
					x * Math.cos(GAME_RESULT_ANGLE) -
					y * Math.sin(GAME_RESULT_ANGLE),
				origin.y +
					x * Math.sin(GAME_RESULT_ANGLE) +
					y * Math.cos(GAME_RESULT_ANGLE)
			];
			expect(
				Math.hypot(
					projected[0]! - card[name][0],
					projected[1]! - card[name][1]
				)
			).toBeLessThan(4);
		}
	}
});

test.each([
	["1001", 1, 0, false, []],
	[
		"1001",
		2,
		8,
		true,
		[
			["starlight", 5, 8],
			["eidolon", 4, 1]
		]
	],
	[
		"1001",
		7,
		8,
		true,
		[
			["starlight", 5, 8],
			["eidolon", 4, 1]
		]
	],
	["1001", 8, 20, false, [["starlight", 5, 20]]],
	[
		"1102",
		2,
		40,
		true,
		[
			["starlight", 5, 40],
			["eidolon", 5, 1]
		]
	],
	["1102", 8, 100, false, [["starlight", 5, 100]]],
	["23000", 2, 40, false, []]
] as const)(
	"conversion tiles show the settled rewards for %s, ownership %i",
	(id, owned, starlight, eidolon, expected) => {
		const pull: SimPull = {
			...fixture([id]).pulls[0]!,
			owned,
			new: owned === 1,
			starlight,
			eidolon
		};
		expect(
			conversionRewards(pull).map(reward => [
				reward.kind,
				reward.rarity,
				reward.amount
			])
		).toEqual(expected);
	}
);

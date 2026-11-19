import fs from "fs";
import {
	parseRedeemRewards,
	redeemRewardIconPath,
	redeemRewardName
} from "@/utilities/hsr/redeemRewards.js";

const summary = (text?: string) =>
	parseRedeemRewards(text).map(({ kind, quantity }) => [kind, quantity]);

describe("parseRedeemRewards", () => {
	// Every string below was returned by hoyo-codes.seria.moe.
	it.each([
		["60 stellar jade", [["stellarJade", 60]]],
		[
			"60 stellar jade and one fuel",
			[
				["stellarJade", 60],
				["fuel", 1]
			]
		],
		[
			"50 stellar jade and 10k credits",
			[
				["stellarJade", 50],
				["credit", 10000]
			]
		],
		[
			"three traveler's guides and two cold jokes",
			[
				["travelersGuide", 3],
				["coldJoke", 2]
			]
		],
		[
			"50 stellar jade, 10k credits, two traveler’s guides, and five bottled soda",
			[
				["stellarJade", 50],
				["credit", 10000],
				["travelersGuide", 2],
				["bottledSoda", 5]
			]
		],
		[
			"30 stellar jade, three traveler’s guides, five condensed aether, four lost gold fragments, and 20k credits",
			[
				["stellarJade", 30],
				["travelersGuide", 3],
				["condensedAether", 5],
				["lostGoldFragment", 4],
				["credit", 20000]
			]
		],
		[
			"Stellar Jade x100, Refined Aether x4",
			[
				["stellarJade", 100],
				["refinedAether", 4]
			]
		],
		[
			"Stellar Jade x100, Credit x50000",
			[
				["stellarJade", 100],
				["credit", 50000]
			]
		],
		[
			"Stellar Jade x100, Traveler's Guide x5",
			[
				["stellarJade", 100],
				["travelersGuide", 5]
			]
		]
	])("parses %s", (text, expected) => {
		expect(summary(text)).toEqual(expected);
	});

	it.each(["", "   ", undefined])("returns nothing for %p", text => {
		expect(parseRedeemRewards(text)).toEqual([]);
	});

	it("keeps a comma-grouped amount as one reward", () => {
		expect(summary("20,000 credits")).toEqual([["credit", 20000]]);
	});

	it("keeps unknown items readable with their quantity", () => {
		expect(parseRedeemRewards("two moon cakes")).toEqual([
			{ name: "moon cakes", quantity: 2 }
		]);
	});

	it("keeps unknown items without a quantity", () => {
		expect(parseRedeemRewards("mystery box")).toEqual([
			{ name: "mystery box" }
		]);
	});
});

describe("redeemRewardName", () => {
	const jade = { kind: "stellarJade", name: "stellar jade" } as const;
	const aether = { kind: "refinedAether", name: "x" } as const;

	it.each([
		["tw", "星瓊", "精煉乙太"],
		["cn", "星琼", "提纯以太"],
		["en", "Stellar Jade", "Refined Aether"]
	] as const)("uses the official %s names", (locale, jadeName, aetherName) => {
		expect(redeemRewardName(jade, locale)).toBe(jadeName);
		expect(redeemRewardName(aether, locale)).toBe(aetherName);
	});

	it("falls back to the parsed name for unknown items", () => {
		expect(redeemRewardName({ name: "moon cakes" }, "tw")).toBe(
			"moon cakes"
		);
	});
});

describe("redeemRewardIconPath", () => {
	it.each([
		"stellarJade",
		"credit",
		"travelersGuide",
		"adventureLog",
		"condensedAether",
		"refinedAether",
		"lostLightdust",
		"lostGoldFragment",
		"lostCrystal",
		"fuel",
		"bottledSoda",
		"coldJoke"
	] as const)("ships an icon for %s", kind => {
		expect(fs.existsSync(redeemRewardIconPath(kind))).toBe(true);
	});
});

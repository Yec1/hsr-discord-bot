import fixture from "./fixtures/enka-hsr-profile.json";
import snapshot from "@/assets/data/scoringProfiles.json";
import { makeProfileCardFixture } from "./fixtures/profile/card";

jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn(async () => { throw new Error("offline"); }) } }));
jest.useFakeTimers();
const { getRelicsScore, destroy } = require("@/utilities/hsr/relics.js") as typeof import("@/utilities/hsr/relics.js");

afterAll(() => { destroy(); jest.useRealTimers(); });

function capturedCharacter() {
	const avatar = fixture.detailInfo.avatarDetailList[0]!;
	return { id: "1502", relics: avatar.relicList.map(relic => ({
		pos: relic.type, rarity: 5, level: relic.level,
		main_affix: { propertyName: relic._flat.props[0]!.type },
		sub_affix: relic.subAffixList.map((a, i) => ({ type: relic._flat.props[i + 1]!.type,
			value: String(relic._flat.props[i + 1]!.value), valueIsExact: true, count: a.cnt, step: a.step ?? 0 }))
	})) };
}

describe("shared relic scoring", () => {
	it("scores Pearl from the generated snapshot without network access", async () => {
		const char = makeProfileCardFixture("tw");
		const before = JSON.stringify(char);
		const score = await getRelicsScore(char);
		expect(score?.isComplete).toBe(true);
		expect(Number(score?.totalScore)).toBeGreaterThan(0);
		expect(score?.[2]?.main_affix?.weight).toBe(1);
		expect(JSON.stringify(char)).toBe(before);
		expect(require("axios").default.get).not.toHaveBeenCalled();
	});

	it("preserves the 40/60 formula with synchronized weights for an exact Enka showcase", async () => {
		const char = capturedCharacter();
		const before = JSON.stringify(char);
		const score = await getRelicsScore(char);
		expect(score?.isComplete).toBe(true);
		expect(score?.isEstimated).toBe(false);
		const weights = snapshot.characters["1502"] as any;
		const aliases: Record<string, string> = { CriticalChance: "CriticalChanceBase", CriticalDamage: "CriticalDamageBase", BreakDamageAddedRatio: "BreakDamageAddedRatioBase", StatusResistance: "StatusResistanceBase", StatusProbability: "StatusProbabilityBase" };
		let expected = 0;
		for (const relic of char.relics) {
			const main = weights.main[relic.pos]?.[relic.main_affix.propertyName] ?? 0;
			const sub = relic.sub_affix.reduce((sum, affix) => sum + (affix.count + affix.step * 0.1) * (weights.weight[aliases[affix.type] ?? affix.type] ?? 0), 0) / weights.max;
			expected += (main * 0.4 + sub * 0.6) * 100;
		}
		expect(score?.totalScore).toBe(expected.toFixed(1));
		expect(JSON.stringify(char)).toBe(before);
	});

	it("returns equal scores when HoYoLAB values uniquely identify the same rolls", async () => {
		const exact = { id: "1503", relics: [{ pos: 1, rarity: 5, level: 0,
			main_affix: { property_type: 27 }, sub_affix: [
				{ type: "DefenceAddedRatio", value: "0.054", count: 1, step: 2, valueIsExact: true },
				{ type: "StatusResistanceBase", value: "0.03888", count: 1, step: 1, valueIsExact: true },
				{ type: "CriticalChanceBase", value: "0.02592", count: 1, step: 0, valueIsExact: true }
			] }] };
		const hoyo = { id: "1503", relics: [{ pos: 1, rarity: 5, level: 0,
			main_property: { property_type: 27 }, properties: [
				{ property_type: 34, value: "5.4%" }, { property_type: 57, value: "3.8%" }, { property_type: 52, value: "2.5%" }
			] }] };
		const [a, b] = await Promise.all([getRelicsScore(exact), getRelicsScore(hoyo)]);
		expect(a?.isComplete).toBe(true); expect(b?.isComplete).toBe(true);
		expect(a?.totalScore).toBe(b?.totalScore);
		expect(a?.effectiveLines).toBe(b?.effectiveLines);
	});

	it("scores the reported Waveflair showcase across decimal-boundary truncation", async () => {
		const p = (property_type: number, value: string) => ({ property_type, value });
		const specs: [number, number, [number, string][]][] = [
			[1, 27, [[29, "19"], [33, "3.8%"], [51, "9"], [53, "16.1%"]]],
			[2, 29, [[33, "3.4%"], [51, "11"], [52, "3.2%"], [57, "3.4%"]]],
			[3, 52, [[27, "42"], [33, "11.6%"], [51, "6"], [56, "4.3%"]]],
			[4, 51, [[27, "80"], [32, "11.2%"], [53, "12.3%"], [57, "3.4%"]]],
			[5, 32, [[31, "33"], [51, "6"], [53, "12.3%"], [57, "8.2%"]]],
			[6, 54, [[32, "8.6%"], [33, "3.8%"], [51, "4"], [52, "8.0%"]]]
		];
		const relics = specs.map(([pos, main, subs]) => ({
			pos, rarity: 5, level: 15, main_property: { property_type: main },
			properties: subs.map(([type, value]) => p(type, value))
		}));
		const score = await getRelicsScore({ id: "1513", relics });
		expect(score?.isComplete).toBe(true);
		expect(score?.isEstimated).toBe(true);
		expect(score?.effectiveLines).toBe(35);
		expect([...score!.effectiveStats].map(([key, stat]) => [key, stat.rolls])).toEqual([
			["Attack", 7], ["Speed", 17], ["CriticalDamage", 7], ["CriticalChance", 4]
		]);
	});

	it("does not publish a partial score when a relic cannot be reconstructed", async () => {
		const char = makeProfileCardFixture("tw");
		char.relics[0].sub_affix[0].value = "9999";
		char.relics[0].sub_affix[0].display = "9999";
		expect(await getRelicsScore(char)).toBeNull();
	});
});

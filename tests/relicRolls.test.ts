import { analyzeRelicRolls, getRelicRollCandidates } from "@/utilities/hsr/relicRolls.js";
import type { RelicAffixLike } from "@/utilities/hsr/relicAffix.js";
import fixture from "./fixtures/enka-hsr-profile.json";

const affix = (type: string, value: string): RelicAffixLike => ({ type, value });

describe("whole-relic roll reconstruction", () => {
	it("preserves every exact Enka count and quality tier in the captured showcase", () => {
		for (const relic of fixture.detailInfo.avatarDetailList[0]!.relicList) {
			const subs = relic.subAffixList.map((a, i) => ({
				type: relic._flat.props[i + 1]!.type, value: relic._flat.props[i + 1]!.value,
				valueIsExact: true, count: a.cnt, step: a.step ?? 0
			}));
			const result = analyzeRelicRolls({ rarity: 5, level: relic.level, sub_affix: subs });
			expect(result.complete).toBe(true);
			expect(result.estimated).toBe(false);
			expect(result.initialRolls).toEqual([3]);
			result.affixes.forEach((a, i) => expect(a).toMatchObject({ rolls: subs[i]!.count, step: subs[i]!.step, source: "provided" }));
		}
	});

	it("uses total-roll constraints to resolve a single-line collision", () => {
		const collision = affix("CriticalChanceBase", "12.9%");
		expect(getRelicRollCandidates(collision, 5)).toEqual([{ rolls: 4, step: 8 }, { rolls: 5, step: 0 }]);
		const result = analyzeRelicRolls({ rarity: 5, level: 15, properties: [collision,
			affix("DefenceAddedRatio", "4.3%"), affix("AttackAddedRatio", "3.4%"), affix("StatusResistanceBase", "3.4%")
		] });
		expect(result.complete).toBe(true);
		expect(result.estimated).toBe(false);
		expect(result.affixes[0]).toMatchObject({ rolls: 5, step: 0, source: "derived" });
		expect(result.initialRolls).toEqual([3]);
	});

	it("keeps both legal starts and selects the lower-score whole combination", () => {
		const relic = { rarity: 5, level: 15, properties: [affix("CriticalChanceBase", "12.9%"),
			affix("DefenceAddedRatio", "4.3%"), affix("AttackAddedRatio", "3.4%"), affix("StatusResistanceBase", "6.9%")
		] };
		const result = analyzeRelicRolls(relic, { CriticalChanceBase: 1 });
		expect(result.initialRolls).toEqual([3, 4]);
		expect(result.estimated).toBe(true);
		expect(result.affixes[0]).toMatchObject({ rolls: 4, step: 8, source: "estimated" });
		expect(result.affixes[0]!.candidates).toHaveLength(2);
		expect(analyzeRelicRolls(relic, { CriticalChanceBase: 1 })).toEqual(result);
	});

	it("preserves the full candidate interval behind truncated speed", () => {
		const candidates = getRelicRollCandidates(affix("SpeedDelta", "7"), 5);
		expect(candidates).toEqual([{ rolls: 3, step: 4 }, { rolls: 3, step: 5 }, { rolls: 3, step: 6 }]);
		expect(getRelicRollCandidates({ type: "SpeedDelta", value: 7.5, display: "7.5", valueIsExact: true }, 5)).toEqual([{ rolls: 3, step: 5 }]);
	});

	it("reconstructs HoYoLAB values truncated immediately below decimal boundaries", () => {
		expect(getRelicRollCandidates(affix("CriticalDamageBase", "16.1%"), 5))
			.toContainEqual({ rolls: 3, step: 1 });
		expect(getRelicRollCandidates(affix("CriticalChanceBase", "8.0%"), 5))
			.toContainEqual({ rolls: 3, step: 1 });
		const result = analyzeRelicRolls({ rarity: 5, level: 15, properties: [
			affix("AttackDelta", "19"), affix("AttackAddedRatio", "3.8%"),
			affix("SpeedDelta", "9"), affix("CriticalDamageBase", "16.1%")
		] });
		expect(result.complete).toBe(true);
		expect(result.affixes.map(a => a.rolls)).toEqual([1, 1, 4, 3]);
	});

	it.each([
		[2, 0, [], [0]],
		[3, 3, [affix("CriticalChanceBase", "1.5%"), affix("CriticalDamageBase", "3.1%")], [1]],
		[4, 0, [affix("CriticalChanceBase", "2.0%"), affix("CriticalDamageBase", "4.1%")], [2]],
		[5, 0, [affix("CriticalChanceBase", "2.5%"), affix("CriticalDamageBase", "5.1%"), affix("AttackAddedRatio", "3.4%")], [3]]
	])("supports rarity %i and level %i without five-star estimates", (rarity, level, properties, initial) => {
		const result = analyzeRelicRolls({ rarity, level, properties });
		expect(result.complete).toBe(true);
		expect(result.initialRolls).toEqual(initial);
	});

	it("does not manufacture zero rolls or quality for impossible data", () => {
		for (const relic of [
			{ rarity: 5, level: 15, properties: [affix("SpeedDelta", "999")] },
			{ rarity: 5, level: 15, properties: [affix("SpeedDelta", "7")] },
			{ rarity: 5, level: 0, properties: [{ type: "SpeedDelta", count: 1, step: 3 }] }
		]) {
			const result = analyzeRelicRolls(relic);
			expect(result.complete).toBe(false);
			expect(result.affixes[0]).toMatchObject({ rolls: null, step: null, source: "unknown" });
		}
	});
});

import characters from "@/assets/data/characters_cht.json";
import data from "@/assets/data/scoringProfiles.json";
import { analyzeEffectiveStats, isEffectiveSubAffix } from "@/utilities/hsr/effectiveStats.js";
import { getSubStatType, SUB_STAT_ICONS } from "@/utilities/hsr/relicAffix.js";

describe("synchronized effective sub-stat weights", () => {
	it("covers every catalog character using the same generated profiles as scoring", () => {
		for (const id of Object.keys(characters)) {
			const profile = (data.characters as any)[id];
			expect(profile).toBeDefined();
			const effective = analyzeEffectiveStats(id, []);
			expect(effective.status).toBe("available");
			expect([...effective.effectiveTypes].sort()).toEqual(Object.keys(profile.weight).filter(k => profile.weight[k] > 0).sort());
		}
	});

	it("counts Pearl's DEF and SPD from the profile instead of stale affix weights, including ornaments", () => {
		const relics = [
			{ sub_affix: [{ type: "DefenceAddedRatio", count: 3, weight: 0 }, { type: "AttackAddedRatio", count: 2, weight: 1 }] },
			null,
			{ properties: [{ property_type: 31, times: 2 }, { property_type: 51, times: 4 }] }
		];
		const before = JSON.stringify(relics);
		const result = analyzeEffectiveStats("1503", relics);
		expect(result.status).toBe("available");
		expect(result.effectiveLines).toBe(9);
		expect(result.totalLines).toBe(11);
		expect(result.effectiveStats.get("Defence")?.rolls).toBe(5);
		expect(result.effectiveStats.get("Speed")?.rolls).toBe(4);
		expect(result.effectivePropertyNames.has("Attack")).toBe(false);
		expect(JSON.stringify(relics)).toBe(before);
	});

	it("distinguishes flat and percent identities before aggregating panel icons", () => {
		expect(getSubStatType({ property_type: 29 })).toBe("AttackDelta");
		expect(getSubStatType({ property_type: 33 })).toBe("AttackAddedRatio");
		expect(getSubStatType({ type: "CriticalChance" })).toBe("CriticalChanceBase");
		expect(getSubStatType({ type: 0, property_type: 34 })).toBe("DefenceAddedRatio");
	});

	it("does not infer crit usefulness for DOT or ATK usefulness for an HP damage dealer", () => {
		const dot = analyzeEffectiveStats("1005", []);
		expect(isEffectiveSubAffix({ type: "CriticalDamageBase" }, dot)).toBe(false);
		expect(isEffectiveSubAffix({ type: "StatusProbabilityBase" }, dot)).toBe(true);
		const hp = analyzeEffectiveStats("1407", []);
		expect(isEffectiveSubAffix({ type: "AttackAddedRatio" }, hp)).toBe(false);
		expect(isEffectiveSubAffix({ type: "HPAddedRatio" }, hp)).toBe(true);
	});

	it.each(["unknown", "9999"])("keeps missing profiles neutral (%s)", id => {
		const result = analyzeEffectiveStats(id, [{ sub_affix: [{ type: "AttackAddedRatio", count: 6 }] }]);
		expect(result.status).toBe("pending");
		expect(result.effectiveLines).toBe(0);
		expect(result.effectiveTypes.size).toBe(0);
		expect(result.effectivePropertyNames.size).toBe(0);
	});

	it("supports missing equipment and marks estimated totals", () => {
		expect(analyzeEffectiveStats("1503", [null]).effectiveLines).toBe(0);
		const result = analyzeEffectiveStats("1503", [{ rarity: 5, properties: [{ property_type: 51, value: "7" }] }]);
		expect(result.hasEstimatedRolls).toBe(true);
		expect(result.effectiveLines).toBe(3);
	});
});

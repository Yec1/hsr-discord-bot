import { getRelicSubAffixEnhancementCount, getRelicSubAffixRollCount } from "@/utilities/hsr/relicEnhancement.js";

describe("getRelicSubAffixEnhancementCount", () => {
	it("keeps an explicit Enka count of one at zero instead of falling back to step", () => {
		expect(getRelicSubAffixEnhancementCount({ count: 1, times: 2 })).toBe(0);
	});

	it("shows at most the five official enhancement rolls", () => {
		expect(getRelicSubAffixEnhancementCount({ count: 6, times: 99 })).toBe(5);
		expect(getRelicSubAffixEnhancementCount({ count: 7 })).toBe(0);
	});

	it("uses legacy times only when count is actually missing", () => {
		expect(getRelicSubAffixEnhancementCount({ times: 4 })).toBe(3);
	});

	it.each([0, 1, 2, 3, 4, 5])("excludes the initial roll from %i enhancements", count => {
		expect(getRelicSubAffixEnhancementCount({ count: count + 1 })).toBe(count);
	});

	it.each([NaN, Infinity, -3, 0])("does not display invalid supplied counts (%s)", count => {
		expect(getRelicSubAffixEnhancementCount({ count, times: 5 })).toBe(0);
	});

	it("does not confuse Enka roll quality with count when cnt is absent", () => {
		expect(getRelicSubAffixRollCount({ times: 5, step: 5 }).source).toBe("unknown");
		expect(getRelicSubAffixEnhancementCount({ times: 5, step: 5 })).toBe(0);
	});

	it.each([
		{ property_type: 34, value: "10.8%" },
		{ type: "DefenceAddedRatio", value: "0.108", display: "10.8%" },
		{ property_type: 34, value: "10.8", display: "10.8%" }
	])("normalizes percentage values before estimating", affix => {
		expect(getRelicSubAffixRollCount(affix)).toMatchObject({ rolls: 2, enhancements: 1, step: 4, source: "derived" });
	});

	it("does not use a five-star estimate for a four-star relic or unknown property", () => {
		expect(getRelicSubAffixRollCount({ property_type: 51, value: "9" }, 4).source).toBe("unknown");
		expect(getRelicSubAffixRollCount({ property_type: 999, value: "99" }).source).toBe("unknown");
	});
});

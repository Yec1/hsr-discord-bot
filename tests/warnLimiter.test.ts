import { createWarnLimiter } from "../src/utilities/core/warnLimiter";

describe("warnLimiter", () => {
	const H = 3600_000;
	it("passes first call, drops repeats in window, passes after", () => {
		const l = createWarnLimiter(6 * H, 10);
		expect(l.shouldLog("a", 0)).toBe(true);
		expect(l.shouldLog("a", 5 * H)).toBe(false);
		expect(l.shouldLog("a", 6 * H)).toBe(true);
	});
	it("keys are independent", () => {
		const l = createWarnLimiter(6 * H, 10);
		expect(l.shouldLog("a", 0)).toBe(true);
		expect(l.shouldLog("b", 1)).toBe(true);
	});
	it("caps entries and evicts oldest", () => {
		const l = createWarnLimiter(6 * H, 3);
		for (let i = 0; i < 5; i++) l.shouldLog(`k${i}`, i);
		expect(l.size()).toBe(3);
		expect(l.shouldLog("k0", 10)).toBe(true);
		expect(l.shouldLog("k4", 11)).toBe(false);
	});
});

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const redeemSource = readFileSync(
	resolve(__dirname, "../src/commands/slash/hsr/redeem.ts"),
	"utf8"
);

const refreshCalls = Array.from(
	redeemSource.matchAll(/\b(autoRefreshCookie|updateCookie)\s*\(([^)]*)\)/g)
);

describe("manual HSR redeem refresh scope", () => {
	it("passes redeem scope to every cookie refresh call", () => {
		expect(refreshCalls.length).toBeGreaterThan(0);
		expect(
			refreshCalls.every(match =>
				/,[\s\S]*["']redeem["']\s*$/.test(match[2] ?? "")
			)
		).toBe(true);
	});
});

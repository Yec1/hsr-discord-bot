import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const dailySource = readFileSync(
	resolve(__dirname, "../src/commands/slash/hsr/daily.ts"),
	"utf8"
);

describe("daily command options", () => {
	it("does not expose or resolve a cross-user target option", () => {
		expect(dailySource).not.toMatch(/\.addUserOption\s*\(/);
		expect(dailySource).not.toContain('getUser("user")');
	});
});

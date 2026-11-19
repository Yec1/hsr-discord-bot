import fs from "fs";
import path from "path";
import tw from "@/assets/languages/tw";
import cn from "@/assets/languages/cn";
import en from "@/assets/languages/en";
import {
	createTranslator,
	resolveBotLocale,
	toHoyoLabLocale,
	toStarRailResPath
} from "@/utilities/core/i18n";

function placeholders(value: string): string[] {
	return [
		...value.matchAll(/<([A-Za-z0-9_]+)>|\{([A-Za-z0-9_]+)\}/g)
	]
		.map(match => match[1] ?? match[2])
		.filter((value): value is string => Boolean(value))
		.sort();
}

function sourceFiles(root: string): string[] {
	return fs.readdirSync(root, { withFileTypes: true }).flatMap(entry => {
		const target = path.join(root, entry.name);
		return entry.isDirectory()
			? sourceFiles(target)
			: entry.isFile() && entry.name.endsWith(".ts")
				? [target]
				: [];
	});
}

describe("bot locale resolution", () => {
	it.each([
		["tw", "en-US", "tw"],
		["cn", "en-US", "cn"],
		["en", "zh-TW", "en"],
		[undefined, "zh-TW", "tw"],
		[undefined, "zh-CN", "cn"],
		[undefined, "fr", "en"]
	])("resolves saved=%s discord=%s to %s", (saved, discord, expected) => {
		expect(resolveBotLocale(saved, discord)).toBe(expected);
	});

	it("maps canonical locales for each external service", () => {
		expect(["tw", "cn", "en"].map(value => toStarRailResPath(value as any)))
			.toEqual(["cht", "cn", "en"]);
		expect(["tw", "cn", "en"].map(value => toHoyoLabLocale(value as any)))
			.toEqual(["zh-tw", "zh-cn", "en-us"]);
	});

	it("never falls back to another language for a missing key", () => {
		expect(createTranslator("en")("missing_test_key")).toBe("missing_test_key");
	});
});

describe("translation contract", () => {
	it("keeps identical keys and placeholders in all language bundles", () => {
		const bundles = [tw, cn, en];
		const expectedKeys = Object.keys(tw).sort();
		for (const bundle of bundles) expect(Object.keys(bundle).sort()).toEqual(expectedKeys);
		for (const key of expectedKeys) {
			const expected = placeholders(tw[key as keyof typeof tw]);
			for (const bundle of bundles) {
				expect(placeholders(bundle[key as keyof typeof bundle])).toEqual(expected);
			}
		}
	});

	it("defines every statically referenced tr key", () => {
		const keys = new Set(Object.keys(tw));
		const missing = new Set<string>();
		for (const file of sourceFiles(path.join(process.cwd(), "src"))) {
			const source = fs.readFileSync(file, "utf8");
			for (const match of source.matchAll(/\btr\(\s*["'`]([^"'`$]+)["'`]/g)) {
				const key = match[1];
				if (key && key !== "forgottenHall_Mode" && !keys.has(key)) missing.add(key);
			}
		}
		expect([...missing]).toEqual([]);
	});
});

import tw from "@/assets/languages/tw.js";
import cn from "@/assets/languages/cn.js";
import en from "@/assets/languages/en.js";
import { LanguageStrings } from "@/types/lang.js";

const langs: { [key: string]: LanguageStrings } = {
	tw: tw,
	cn: cn,
	en: en
};

export type BotLocale = "tw" | "cn" | "en";

/**
 * Resolve every locale source to the bot's three supported locales.
 * A saved `/locale` preference always wins over Discord's UI locale.
 */
export function resolveBotLocale(
	savedLocale?: unknown,
	discordLocale?: unknown
): BotLocale {
	const normalize = (value: unknown): BotLocale | null => {
		if (typeof value !== "string") return null;
		const locale = value.trim().toLowerCase().replace(/_/g, "-");
		if (locale === "tw" || locale === "cht" || locale === "zh-tw")
			return "tw";
		if (
			locale === "cn" ||
			locale === "chs" ||
			locale === "zh-cn" ||
			locale === "zh-hans"
		)
			return "cn";
		if (locale === "en" || locale.startsWith("en-")) return "en";
		return null;
	};

	return normalize(savedLocale) ?? normalize(discordLocale) ?? "en";
}

export function toStarRailResPath(locale: BotLocale): "cht" | "cn" | "en" {
	return locale === "tw" ? "cht" : locale;
}

export function toHoyoLabLocale(
	locale: BotLocale
): "zh-tw" | "zh-cn" | "en-us" {
	return locale === "tw" ? "zh-tw" : locale === "cn" ? "zh-cn" : "en-us";
}

/**
 * @description 創建翻譯器
 * @param lang - 語言
 * @returns 翻譯器
 */
export function createTranslator(lang: string) {
	lang = resolveBotLocale(lang);

	return function i18n(
		string: string,
		options?: Record<string, string | number>,
		...args: any[]
	): string {
		let str =
			langs[lang]?.[string as keyof LanguageStrings];
		if (!str) return string;

		// Handle string type translations
		if (options) {
			for (let [key, value] of Object.entries(options)) {
				str = str.replace(`<${key}>`, `${value}`);
			}
		}
		if (args) {
			for (let [index, value] of Object.entries(args)) {
				str = str.replace(`%${index}%`, `${value}`);
			}
		}
		return str;
	};
}

export function toI18nLang(str: string) {
	return resolveBotLocale(undefined, str);
}

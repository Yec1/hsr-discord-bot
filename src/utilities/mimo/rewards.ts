import { locales, uiLocale, type UiLocale } from "./presentation.js";
export const rewardNames = {
	stellarJade: ["Stellar Jade", "星瓊", "星琼"],
	credit: ["Credit", "信用點", "信用点"],
	travelersGuide: ["Traveler's Guide", "漫遊指南", "漫游指南"],
	adventureLog: ["Adventure Log", "冒險紀錄", "冒险记录"],
	condensedAether: ["Condensed Aether", "凝縮乙太", "凝缩以太"],
	refinedAether: ["Refined Aether", "精煉乙太", "提纯以太"],
	lostLightdust: ["Lost Lightdust", "遺失光塵", "遗失光尘"],
	lostGoldFragment: ["Lost Gold Fragment", "遺失碎金", "遗失碎金"],
	lostCrystal: ["Lost Crystal", "遺失晶塊", "遗失晶块"]
} as const;
export type RewardKind = keyof typeof rewardNames;
const rewardAliases: Partial<Record<RewardKind, string[]>> = {
	credit: ["Credits"],
	travelersGuide: ["Traveler’s Guide", "Travelers Guide"]
};
export function rewardIcon(kind?: string): string | undefined {
	return kind && kind in rewardNames
		? `src/assets/image/icon/reward/${kind}.png`
		: undefined;
}
export function rewardName(kind: string, locale: unknown): string {
	return (
		rewardNames[kind as RewardKind]?.[locales.indexOf(uiLocale(locale))] ||
		kind
	);
}
function key(value: string) {
	return value
		.toLowerCase()
		.normalize("NFKC")
		.replace(/[’'\s_\-\u2010-\u2015\u2212]/g, "");
}
export function identifyReward(name: string): RewardKind | undefined {
	const normalized = key(name);
	for (const [kind, names] of Object.entries(rewardNames))
		for (const n of [
			...names,
			...(rewardAliases[kind as RewardKind] || [])
		])
			if (normalized.includes(key(n))) return kind as RewardKind;
	return undefined;
}
export interface RewardDetail {
	kind?: string | undefined;
	name: string;
	quantity?: number | undefined;
	icon?: string | undefined;
}
export function localizeReward(
	value: RewardDetail,
	locale: unknown
): RewardDetail {
	const kind = value.kind || identifyReward(value.name);
	return {
		...value,
		kind,
		name: kind ? rewardName(kind, locale) : value.name
	};
}
const wordAmounts: Record<string, number> = {
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10,
	eleven: 11,
	twelve: 12,
	thirteen: 13,
	fourteen: 14,
	fifteen: 15,
	sixteen: 16,
	seventeen: 17,
	eighteen: 18,
	nineteen: 19,
	twenty: 20
};
const leadingQuantity = new RegExp(
	`^([\\d,]+|${Object.keys(wordAmounts).join("|")})\\s+(.+)$`,
	"i"
);
export function parseRewardText(value: string, icon?: string): RewardDetail {
	value = value
		.normalize("NFKC")
		.trim()
		.replace(/^and\s+/i, "");
	const match = value.match(
		/(?:[×x＊*]\s*([\d,]+)|\b([\d,]+)\s*[×x＊*])\s*/i
	);
	const leading = value.match(leadingQuantity);
	const amount = match
		? Number((match[1] || match[2])!.replace(/,/g, ""))
		: leading
			? (wordAmounts[leading[1]!.toLowerCase()] ??
				Number(leading[1]!.replace(/,/g, "")))
			: undefined;
	const name = match
		? value.replace(match[0], "").trim()
		: leading
			? leading[2]!.trim()
			: value.trim();
	return {
		name,
		kind: identifyReward(name),
		quantity: amount && Number.isSafeInteger(amount) ? amount : undefined,
		icon
	};
}
export function normalizeRewardDetails(
	value: unknown,
	icons: string[] = []
): RewardDetail[] {
	const split = (text: string) =>
		text
			.split(/[、;\n+]|,\s+(?=[^\d\s]|\d+\s+\D)/)
			.map(v => v.trim())
			.filter(Boolean);
	const list =
		typeof value === "string"
			? split(value)
			: Array.isArray(value)
				? value
				: [];
	return list.flatMap((v, i): RewardDetail[] => {
		if (typeof v === "string")
			return split(v).map((part, j) =>
				parseRewardText(part, j === 0 ? icons[i] : undefined)
			);
		if (!v || typeof v.name !== "string") return [];
		return [
			{
				name: v.name,
				kind: v.kind || identifyReward(v.name),
				quantity:
					typeof (v.quantity ?? v.cnt ?? v.count) === "number"
						? (v.quantity ?? v.cnt ?? v.count)
						: undefined,
				icon: v.icon || v.icon_url || icons[i]
			}
		];
	});
}
export function rewardLabel(value: RewardDetail, locale: UiLocale) {
	const r = localizeReward(value, locale);
	return (
		r.name +
		(r.quantity === undefined
			? ""
			: ` × ${r.quantity.toLocaleString(locale === "tw" ? "zh-TW" : locale === "cn" ? "zh-CN" : locale)}`)
	);
}

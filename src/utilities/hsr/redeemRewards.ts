import path from "path";
import type { BotLocale } from "@/utilities/core/i18n.js";

// Official names from Mar-7th/StarRailRes index_new/{cht,cn,en}/items.json.
// Icons in src/assets/image/icon/reward come from the same repo's icon/item.
const REWARD_NAMES = {
	stellarJade: { tw: "星瓊", cn: "星琼", en: "Stellar Jade" },
	credit: { tw: "信用點", cn: "信用点", en: "Credit" },
	travelersGuide: { tw: "漫遊指南", cn: "漫游指南", en: "Traveler's Guide" },
	adventureLog: { tw: "冒險紀錄", cn: "冒险记录", en: "Adventure Log" },
	condensedAether: { tw: "凝縮乙太", cn: "凝缩以太", en: "Condensed Aether" },
	refinedAether: { tw: "精煉乙太", cn: "提纯以太", en: "Refined Aether" },
	lostLightdust: { tw: "遺失光塵", cn: "遗失光尘", en: "Lost Lightdust" },
	lostGoldFragment: {
		tw: "遺失碎金",
		cn: "遗失碎金",
		en: "Lost Gold Fragment"
	},
	lostCrystal: { tw: "遺失晶塊", cn: "遗失晶块", en: "Lost Crystal" },
	fuel: { tw: "燃料", cn: "燃料", en: "Fuel" },
	bottledSoda: { tw: "罐裝快樂水", cn: "罐装快乐水", en: "Bottled Soda" },
	coldJoke: { tw: "冷笑話", cn: "冷笑话", en: "Cold Joke" }
} as const;

export type RedeemRewardKind = keyof typeof REWARD_NAMES;

export interface RedeemReward {
	kind?: RedeemRewardKind;
	name: string;
	quantity?: number;
}

const WORD_AMOUNTS: Record<string, number> = {
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10
};

// Ignores case, plurals and straight/curly apostrophes.
const rewardKey = (name: string) =>
	name
		.toLowerCase()
		.replace(/[^a-z]/g, "")
		.replace(/s$/, "");

const KIND_BY_KEY = new Map(
	(Object.keys(REWARD_NAMES) as RedeemRewardKind[]).map(kind => [
		rewardKey(REWARD_NAMES[kind].en),
		kind
	])
);

function parseAmount(value: string): number | undefined {
	const word = WORD_AMOUNTS[value.toLowerCase()];
	if (word) return word;
	const match = value.match(/^(\d[\d,]*)(k?)$/i);
	if (!match) return undefined;
	const amount =
		Number(match[1]!.replace(/,/g, "")) * (match[2] ? 1000 : 1);
	return Number.isSafeInteger(amount) ? amount : undefined;
}

function parseReward(text: string): RedeemReward {
	// "Stellar Jade x100" or "60 stellar jade" / "three guides" / "20k credits"
	const suffix = text.match(/^(.+?)\s*[x×*]\s*(\d[\d,]*k?)$/i);
	const leading = text.match(/^(\S+)\s+(.+)$/);
	const leadingAmount = leading ? parseAmount(leading[1]!) : undefined;

	const name = suffix
		? suffix[1]!
		: leadingAmount !== undefined
			? leading![2]!
			: text;
	const quantity = suffix ? parseAmount(suffix[2]!) : leadingAmount;
	const kind = KIND_BY_KEY.get(rewardKey(name));

	return {
		name,
		...(kind ? { kind } : {}),
		...(quantity !== undefined ? { quantity } : {})
	};
}

/** Parses the free-form English reward text from the codes API. */
export function parseRedeemRewards(text?: string): RedeemReward[] {
	return (text ?? "")
		.normalize("NFKC")
		.split(/,\s+(?:and\s+)?|\s+and\s+|[、;\n]/i)
		.map(part => part.trim())
		.filter(Boolean)
		.map(parseReward);
}

export function redeemRewardName(
	reward: RedeemReward,
	locale: BotLocale
): string {
	return reward.kind ? REWARD_NAMES[reward.kind][locale] : reward.name;
}

export function redeemRewardIconPath(kind: RedeemRewardKind): string {
	return path.join(
		process.cwd(),
		"src/assets/image/icon/reward",
		`${kind}.png`
	);
}

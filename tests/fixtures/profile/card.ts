import { createTranslator, type BotLocale } from "@/utilities/core/i18n.js";

export function makeProfileCardFixture(locale: BotLocale, id = "1503"): any {
	const tr = createTranslator(locale);
	const stat = (key: string, value: string, count?: number) => ({
		type: ({ MaxHP: "HPDelta", Attack: "AttackDelta", Defence: "DefenceDelta", Speed: "SpeedDelta", CriticalChance: "CriticalChanceBase", CriticalDamage: "CriticalDamageBase", StatusProbability: "StatusProbabilityBase", StatusResistance: "StatusResistanceBase", BreakUp: "BreakDamageAddedRatioBase" } as Record<string, string>)[key] ?? key,
		name: tr(`property_${key}` as any), display: value, value, weight: 0,
		icon: `icon/property/icon${key}.png`, ...(count === undefined ? {} : { count })
	});
	const sub = (key: string, value: string, enhancements: number, ratio = false) => {
		const v = stat(key, value, enhancements + 1);
		if (ratio) v.type = `${key === "MaxHP" ? "HP" : key}AddedRatio`;
		return v;
	};
	const property = (key: string, final: string, base = "0", add = "0") => ({ ...stat(key, final), final, base, add });
	const mains = [stat("MaxHP", "705"), stat("Attack", "352"), stat("HealRatio", "34.5%"), stat("Speed", "25"), stat("Defence", "54.0%"), stat("EnergyRecovery", "19.4%")];
	mains[2]!.type = "HealRatioBase";
	mains[4]!.type = "DefenceAddedRatio";
	mains[5]!.type = "SPRatioBase";
	const subs = [
		[sub("Attack", "38", 1), sub("Defence", "4.3%", 0, true), sub("Speed", "7", 2), sub("Attack", "8.2%", 1, true)],
		[sub("Attack", "6.9%", 1, true), sub("Defence", "4.3%", 0, true), sub("Speed", "11", 4), sub("StatusProbability", "3.4%", 0)],
		[sub("Defence", "10.8%", 1, true), sub("Speed", "9", 3), sub("BreakUp", "5.1%", 0), sub("CriticalChance", "3.2%", 0)],
		[sub("Defence", "71", 3), sub("Defence", "15.1%", 2, true), sub("CriticalChance", "2.9%", 0), sub("BreakUp", "5.1%", 0)],
		[sub("Speed", "7", 2), sub("CriticalChance", "9.0%", 2), sub("StatusResistance", "3.4%", 0), sub("StatusProbability", "3.4%", 0)],
		[sub("Attack", "57", 2), sub("Defence", "10.8%", 1, true), sub("Speed", "4", 1), sub("StatusResistance", "8.2%", 1)]
	];
	const relics = mains.map((main_affix, i) => ({ id: String(61011 + i), pos: i + 1, name: "Relic", level: 15, rarity: 5,
		icon: i < 4 ? `icon/relic/101_${i}.png` : `icon/relic/301_${i - 4}.png`, main_affix, sub_affix: subs[i] }));
	return {
		id, name: id === "1503" ? ({ tw: "真珠", cn: "真珠", en: "Pearl" }[locale]) : ({ tw: "姬子", cn: "姬子", en: "Himeko" }[locale]),
		level: 80, rank: 0, rarity: 5, icon: "", element: { id: "Ice", icon: "icon/element/Ice.png", color: "#47C7FD" },
		path: { id: "Elation", name: locale === "en" ? "Elation" : "歡愉", icon: "icon/path/elation.png" },
		rank_icons: Array.from({ length: 6 }, (_, i) => `icon/skill/${id}_rank${i + 1}.png`),
		properties: [property("MaxHP", "2755", "2049", "705"), property("Attack", "1532", "941", "590"), property("Defence", "2566", "1124", "1442"), property("Speed", "179", "99", "80"),
			property("CriticalChance", "20.2%"), property("CriticalDamage", "50.0%"), property("BreakUp", "10.3%"), property("Joy", "30.0%"), property("HealRatio", "34.5%"), property("EnergyRecovery", "124.4%"), property("StatusProbability", "6.9%"), property("StatusResistance", "21.6%")],
		relics: relics.slice(0, 4), ornaments: relics.slice(4),
		light_cone: { id: "21064", name: locale === "en" ? "Mushroom Adventures" : "菇菇嘎嘎歷險記", level: 80, rank: 5, icon: "icon/light_cone/21064.png" },
		skills: ["Normal", "BPSkill", "Ultra", "Talent", "ElationSkill"].map((type, i) => ({ id: String(i), type, point_type: i === 4 ? 4 : 2, level: i ? 10 : 6, icon: `icon/skill/${id}_${["basic_atk", "skill", "ultimate", "talent", "elation"][i]}.png`, type_text: (locale === "en" ? ["Basic ATK", "Skill", "Ultimate", "Talent", "Elation Skill"] : locale === "cn" ? ["普攻", "战技", "终结技", "天赋", "欢愉技"] : ["普通攻擊", "戰技", "終結技", "天賦", "歡愉技"])[i] })),
		skill_trees: []
	};
}

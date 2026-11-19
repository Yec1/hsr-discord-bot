/** Canonical sub-stat identities. Flat and percentage bonuses must stay distinct. */
export const SUB_STAT_ICONS: Readonly<Record<string, string>> = {
	HPDelta: "MaxHP", HPAddedRatio: "MaxHP",
	AttackDelta: "Attack", AttackAddedRatio: "Attack",
	DefenceDelta: "Defence", DefenceAddedRatio: "Defence",
	SpeedDelta: "Speed", CriticalChanceBase: "CriticalChance",
	CriticalDamageBase: "CriticalDamage", StatusProbabilityBase: "StatusProbability",
	StatusResistanceBase: "StatusResistance", BreakDamageAddedRatioBase: "BreakUp"
};

const PROPERTY_TYPES: Readonly<Record<string, string>> = {
	27: "HPDelta", 29: "AttackDelta", 31: "DefenceDelta", 32: "HPAddedRatio",
	33: "AttackAddedRatio", 34: "DefenceAddedRatio", 51: "SpeedDelta",
	52: "CriticalChanceBase", 53: "CriticalDamageBase", 56: "StatusProbabilityBase",
	57: "StatusResistanceBase", 59: "BreakDamageAddedRatioBase"
};
const ALIASES: Readonly<Record<string, string>> = {
	CriticalChance: "CriticalChanceBase", CriticalDamage: "CriticalDamageBase",
	StatusProbability: "StatusProbabilityBase", StatusResistance: "StatusResistanceBase",
	BreakDamageAddedRatio: "BreakDamageAddedRatioBase"
};

export interface RelicAffixLike {
	type?: string | number | undefined;
	property_type?: string | number | undefined;
	propertyName?: string | undefined;
	value?: string | number | undefined;
	/** Enka _flat values retain precision independently of rounded display. */
	valueIsExact?: boolean | undefined;
	display?: string | undefined;
	count?: number | null | undefined;
	times?: number | null | undefined;
	step?: number | undefined;
	name?: string | undefined;
	icon?: string | undefined;
}

export function getSubStatType(affix: RelicAffixLike): string | undefined {
	for (const raw of [affix.type, affix.property_type, affix.propertyName]) {
		if (raw == null) continue;
		const key = String(raw);
		const type = PROPERTY_TYPES[key] ?? ALIASES[key] ?? key;
		if (Object.hasOwn(SUB_STAT_ICONS, type)) return type;
	}
	return undefined;
}

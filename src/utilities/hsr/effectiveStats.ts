import { getCachedScoringProfile, type ScoringWeights } from "./scoringProfiles.js";
import { getSubStatType, SUB_STAT_ICONS, type RelicAffixLike } from "./relicAffix.js";
import { analyzeRelicRolls, type RelicRollAnalysis } from "./relicRolls.js";

export interface EffectiveRelicLike {
	level?: number | undefined;
	rarity?: number | undefined;
	sub_affix?: readonly RelicAffixLike[] | undefined;
	properties?: readonly RelicAffixLike[] | undefined;
}
export interface EffectiveStat {
	rolls: number;
	unknownRolls: boolean;
	name: string;
	icon: string;
}
export interface EffectiveStatsAnalysis {
	status: "available" | "pending";
	effectiveTypes: ReadonlySet<string>;
	effectivePropertyNames: ReadonlySet<string>;
	effectiveStats: ReadonlyMap<string, EffectiveStat>;
	effectiveLines: number;
	totalLines: number;
	hasEstimatedRolls: boolean;
	hasUnknownRolls: boolean;
}

export function isEffectiveSubAffix(
	affix: RelicAffixLike,
	analysis: EffectiveStatsAnalysis
): boolean {
	const type = getSubStatType(affix);
	return type !== undefined && analysis.effectiveTypes.has(type);
}

/** Uses the same immutable weights as scoring; cached profiles also work offline. */
export function analyzeEffectiveStats(
	characterId: string | number,
	relics: readonly (EffectiveRelicLike | null | undefined)[],
	resolved?: readonly (RelicRollAnalysis | null | undefined)[],
	profile: ScoringWeights | null | undefined = getCachedScoringProfile(characterId)
): EffectiveStatsAnalysis {
	const status = profile ? "available" : "pending";
	const effectiveTypes = new Set(Object.entries(profile?.weight ?? {}).filter(([, weight]) => weight > 0).map(([type]) => type));
	const effectivePropertyNames = new Set<string>();
	for (const type of effectiveTypes) {
		const icon = SUB_STAT_ICONS[type];
		if (icon) effectivePropertyNames.add(icon);
	}
	const effectiveStats = new Map<string, EffectiveStat>();
	let effectiveLines = 0;
	let totalLines = 0;
	let hasEstimatedRolls = false;
	let hasUnknownRolls = false;
	for (const [relicIndex, relic] of relics.entries()) {
		if (!relic) continue;
		const analysis = resolved?.[relicIndex] ?? analyzeRelicRolls(relic, profile?.weight ?? {});
		for (const [index, affix] of (relic.sub_affix ?? relic.properties ?? []).entries()) {
			const count = analysis.affixes[index]!;
			totalLines += count.rolls ?? 0;
			hasEstimatedRolls ||= count.source === "estimated";
			hasUnknownRolls ||= count.source === "unknown";
			const type = getSubStatType(affix);
			if (!type || !effectiveTypes.has(type)) continue;
			const key = SUB_STAT_ICONS[type]!;
			effectiveLines += count.rolls ?? 0;
			const previous = effectiveStats.get(key);
			effectiveStats.set(key, {
				rolls: (previous?.rolls ?? 0) + (count.rolls ?? 0),
				unknownRolls: Boolean(previous?.unknownRolls || count.rolls === null),
				name: affix.name || key,
				icon: `icon/property/icon${key}.png`
			});
		}
	}
	return { status, effectiveTypes, effectivePropertyNames, effectiveStats,
		effectiveLines, totalLines, hasEstimatedRolls, hasUnknownRolls };
}

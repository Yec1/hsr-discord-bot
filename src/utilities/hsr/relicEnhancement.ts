import type { RelicAffixLike } from "./relicAffix.js";
import { getRelicSubAffixRollCount } from "./relicRolls.js";
export { getRelicSubAffixRollCount, type RelicRollCount } from "./relicRolls.js";
export type RelicSubAffixEnhancementLike = RelicAffixLike;

export function getRelicSubAffixEnhancementCount(affix: RelicAffixLike, rarity = 5): number {
	return getRelicSubAffixRollCount(affix, rarity).enhancements ?? 0;
}

import { analyzeEffectiveStats, type EffectiveStatsAnalysis } from "./effectiveStats.js";
import { analyzeRelicRolls, type RelicRollAnalysis } from "./relicRolls.js";
import { getSubStatType, SUB_STAT_ICONS, type RelicAffixLike } from "./relicAffix.js";
import { getScoringProfile, scoringProfileStore, type ScoringWeights } from "./scoringProfiles.js";
import { propertyMap } from "@/utilities/hsr/constants.js";

interface PropertyTranslate {
	[key: number]: string;
}

interface MainAffix {
	type?: number;
	property_type?: number;
	name?: string;
	value?: string;
	display?: string;
	icon?: string;
	weight?: number;
	propertyName?: string;
}

interface SubAffix extends RelicAffixLike { weight?: number }

interface Relic {
	rarity?: number;
	main_affix?: MainAffix;
	main_property?: MainAffix;
	sub_affix?: SubAffix[];
	properties?: SubAffix[];
	level?: number;
	scoreN?: string;
	grade?: Grade;
}

interface Character {
	id: string;
	relics?: Relic[];
	ornaments?: Relic[];
}

type Weights = ScoringWeights;

interface Grade {
	grade: string;
	color: string;
}

interface EffectiveStat {
	rolls: number;
	name: string;
	icon: string;
}

interface RelicsResult {
	effectiveAnalysis: EffectiveStatsAnalysis;
	profileHash: string;
	rollAnalysis: (RelicRollAnalysis | null)[];
	isEstimated: boolean;
	isComplete: boolean;
	totalScore: string;
	totalGrade: Grade;
	scoreType: string;
	effectiveLines: number;
	totalLines: number;
	effectivePropertyNames: Set<string>;
	effectiveStats: Map<string, EffectiveStat>;
	[key: number]: Relic;
}

const propertyTranslate: PropertyTranslate = {
	12: "PhysicalAddedRatio",
	14: "FireAddedRatio",
	16: "IceAddedRatio",
	18: "ThunderAddedRatio",
	20: "WindAddedRatio",
	22: "QuantumAddedRatio",
	24: "ImaginaryAddedRatio",
	27: "HPDelta", // 小生命
	29: "AttackDelta", // 小攻击
	31: "DefenceDelta", // 小防御
	32: "HPAddedRatio", // 大生命
	33: "AttackAddedRatio", // 大攻击
	34: "DefenceAddedRatio", // 大防御
	51: "SpeedDelta",
	52: "CriticalChanceBase",
	53: "CriticalDamageBase",
	54: "SPRatioBase",
	55: "HealRatioBase",
	56: "StatusProbabilityBase",
	57: "StatusResistanceBase",
	59: "BreakDamageAddedRatioBase"
};

// One updater and one immutable snapshot serve every lookup path.
scoringProfileStore.start();

async function getRelicsScore(
	character: Character,
	scoreType: string = "SRS-N"
): Promise<RelicsResult | null> {
	const charScore = await getScoringProfile(character.id);
	if (!charScore) return null;

	character = structuredClone(character);
	let totalScoreN = 0;
	let validRelicCount = 0;
	// 初始化長度為 6 的空陣列，對應 6 個槽位
	const allRelics: (Relic | null)[] = [null, null, null, null, null, null];

	// 映射遺器 (Head=1, Hand=2, Body=3, Feet=4, Sphere=5, Rope=6) -> index 0-5
	(character.relics || []).forEach(relic => {
		const pos = (relic as any).pos || (relic as any).type;
		if (typeof pos === "number" && pos >= 1 && pos <= 6) {
			allRelics[pos - 1] = relic;
		} else if (typeof pos === "string") {
			const map: Record<string, number> = {
				HEAD: 0,
				HAND: 1,
				BODY: 2,
				FOOT: 3,
				OBJECT: 4,
				NECK: 5,
				PLANAR_SPHERE: 4,
				LINK_ROPE: 5
			};
			const p = pos.toUpperCase();
			if (map[p] !== undefined) allRelics[map[p]] = relic;
		}
	});

	// 映射飾品 (Object=1/5, Neck=2/6) -> index 4-5
	// 注意：飾品的 pos 通常是 1(位面球) 和 2(連結繩)，對應 index 4 和 5
	// 但有時也會是 5(位面球) 和 6(連結繩)
	(character.ornaments || []).forEach(ornament => {
		const pos = (ornament as any).pos || (ornament as any).type;
		if (typeof pos === "number") {
			if (pos >= 1 && pos <= 2) {
				allRelics[pos + 3] = ornament;
			} else if (pos === 5 || pos === 6) {
				allRelics[pos - 1] = ornament;
			}
		} else if (typeof pos === "string") {
			const map: Record<string, number> = {
				OBJECT: 4,
				NECK: 5,
				PLANAR_SPHERE: 4,
				LINK_ROPE: 5
			};
			const p = pos.toUpperCase();
			if (map[p] !== undefined) allRelics[map[p]] = ornament;
		}
	});

	const rollAnalysis = allRelics.map(relic => relic ? analyzeRelicRolls(relic, charScore.weight) : null);
	if (rollAnalysis.some(analysis => analysis && !analysis.complete)) return null;
	const effective = analyzeEffectiveStats(character.id, allRelics, rollAnalysis, charScore);

	for (let i = 0; i < allRelics.length; i++) {
		const relic = allRelics[i];
		// 如果該槽位沒有聖遺物，跳過評分
		if (!relic) continue;

		// i+1 對應權重表中的槽位編號 (1-6)
		const mainScore = calculateMainAffixScore(relic, charScore, i + 1);
		const subScore = calculateSubScore(relic, charScore, rollAnalysis[i]!);

		// SRS-N: 主词条归一化得分 * 40% + 副词条归一化得分 * 60%
		let relicScoreN = mainScore * 0.4 + subScore * 0.6;

		// SRS-M: 对 SRS-N 得分取平方根
		if (scoreType === "SRS-M") {
			relicScoreN = Math.sqrt(relicScoreN);
		}

		totalScoreN += parseFloat(relicScoreN.toString());
		relic.scoreN = (relicScoreN * 100).toFixed(1);
		relic.grade = calculateGrade(relic.scoreN);
		validRelicCount++;
	}

	// 計算總分：所有有效聖遺物的分數相加 (SRS 標準)
	// 總評級則根據平均分數計算
	const totalScore = (totalScoreN * 100).toFixed(1);
	const averageScore =
		validRelicCount > 0
			? ((totalScoreN * 100) / validRelicCount).toFixed(1)
			: "0.0";
	const totalGrade = calculateGrade(averageScore);

	// 返回結果
	const result: any = allRelics;
	result.rollAnalysis = rollAnalysis;
	result.effectiveAnalysis = effective;
	result.profileHash = charScore.contentHash;
	result.isEstimated = rollAnalysis.some(analysis => analysis?.estimated);
	result.isComplete = validRelicCount > 0;
	result.totalScore = totalScore;
	result.totalGrade = totalGrade;
	result.scoreType = scoreType;
	result.effectiveLines = effective.effectiveLines;
	result.totalLines = effective.totalLines;
	result.effectivePropertyNames = effective.effectivePropertyNames;
	result.effectiveStats = effective.effectiveStats;

	return result;
}

function calculateMainAffixScore(
	relic: Relic,
	weights: Weights,
	index: number
): number {
	const mainAffix = relic.main_affix || relic.main_property;
	if (!mainAffix) return 0;

	const affixType = mainAffix.property_type || mainAffix.type || mainAffix.propertyName;
	const calAffixType = propertyTranslate[affixType as number] || affixType;
	const weight = weights.main[index.toString()]?.[calAffixType!] || 0;
	const level = Number(relic.level) || 0;

	// SRS 评分：主词条归一化得分 = (等级+1)/16 * 权重
	// 0 级到 15 级分别对应基础分 1/16 到 16/16
	const score = ((level + 1) / 16) * weight;

	// 为了兼容性，将计算出的权重添加到 mainAffix 对象
	mainAffix.weight = weight;

	// 如果从对象没有 main_affix，创建它以兼容旧结构
	if (!relic.main_affix) {
		relic.main_affix = {
			...mainAffix,
			type: affixType as any,
			// 仅显示添加必要的字段
			name: mainAffix.name || "",
			propertyName: propertyMap[affixType as number] || "",
			display: mainAffix.value || mainAffix.display || "0",
			icon:
				mainAffix.icon?.replace(/^Icon/, "icon") ||
				`icon/property/icon${propertyMap[affixType as number]}.png`
		};
	}

	return score;
}

function calculateSubScore(relic: Relic, weights: Weights, analysis: RelicRollAnalysis): number {
	const subs = relic.sub_affix ?? relic.properties ?? [];
	let rawScore = 0;
	relic.sub_affix = subs.map((sub, index) => {
		const type = getSubStatType(sub)!;
		const weight = weights.weight[type] ?? 0;
		const count = analysis.affixes[index]!;
		rawScore += (count.rolls! + count.step! * 0.1) * weight;
		return { ...sub, type, weight, propertyName: SUB_STAT_ICONS[type],
			count: count.rolls!, step: count.step!, display: sub.display ?? String(sub.value ?? "") };
	});
	return rawScore / (weights.max || 1);
}

const grades: { [key: string]: { threshold: number; color: string } } = {
	D: { threshold: 0, color: "#9DB2BF" },
	C: { threshold: 40, color: "#9DB2BF" },
	B: { threshold: 50, color: "#78C1F3" },
	A: { threshold: 60, color: "#525FE1" },
	S: { threshold: 70, color: "#F29727" },
	SS: { threshold: 80, color: "#F29727" },
	SSS: { threshold: 85, color: "#F24C3D" },
	ACE: { threshold: 90, color: "#F24C3D" }
};
const sortedGrades = Object.keys(grades).sort(
	(a, b) => (grades[a]?.threshold || 0) - (grades[b]?.threshold || 0)
);

function calculateGrade(score: string): Grade {
	let grade = "D";

	for (let i = 0; i < sortedGrades.length; i++) {
		const current = sortedGrades[i];
		if (current && parseFloat(score) >= (grades[current]?.threshold || 0))
			grade = current;
		else continue;
	}

	return { grade: grade, color: grades[grade]?.color || "#9DB2BF" };
}

/** Trigger a fresh remote check, coalescing any update already in progress. */
export async function forceUpdateCheck(): Promise<void> {
	await scoringProfileStore.refresh(true);
}

export function getLastUpdateTime(): number {
	const updatedAt = scoringProfileStore.getSnapshot()?.updatedAt;
	return updatedAt ? Date.parse(updatedAt) : 0;
}

export function destroy(): void {
	scoringProfileStore.stop();
}

export { getRelicsScore };

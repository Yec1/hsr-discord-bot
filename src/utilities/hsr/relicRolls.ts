import { readFileSync } from "node:fs";
import { getSubStatType, type RelicAffixLike } from "./relicAffix.js";

export interface RelicRollCandidate { rolls: number; step: number }
export interface RelicRollCount {
	rolls: number | null;
	enhancements: number | null;
	step: number | null;
	source: "provided" | "derived" | "estimated" | "unknown";
	candidates: readonly RelicRollCandidate[];
}
export interface RelicRollInput {
	rarity?: number | undefined;
	level?: number | undefined;
	sub_affix?: readonly RelicAffixLike[] | undefined;
	properties?: readonly RelicAffixLike[] | undefined;
}
export interface RelicRollAnalysis {
	affixes: RelicRollCount[];
	initialRolls: number[];
	complete: boolean;
	estimated: boolean;
}

type RollTable = Record<string, Record<string, { base: number; step: number }>>;
const rollTable: RollTable = JSON.parse(readFileSync("./src/assets/data/relicRolls.json", "utf8")).rarities;
const unknown = (): RelicRollCount => ({ rolls: null, enhancements: null, step: null, source: "unknown", candidates: [] });

function providedCount(affix: RelicAffixLike): number | null | undefined {
	// Legacy times is a count only if it is not the Enka step alias.
	return affix.count ?? (affix.step === undefined ? affix.times : undefined);
}

function matchesValue(affix: RelicAffixLike, type: string, value: number): boolean {
	const raw = String(affix.value ?? affix.display ?? "").trim();
	if (!raw) return true; // Explicit count/step can still be authoritative.
	const ratio = !["HPDelta", "AttackDelta", "DefenceDelta", "SpeedDelta"].includes(type);
	const numeric = Number(raw.replace(/%$/, ""));
	if (!Number.isFinite(numeric) || numeric <= 0) return false;
	if (affix.valueIsExact) {
		const target = raw.endsWith("%") ? numeric / 100 : numeric;
		return Math.abs(value - target) <= (ratio ? 0.000001 : 0.0002);
	}
	if (ratio && !raw.endsWith("%") && numeric < 1) return Math.abs(value - numeric) <= 0.000001;
	// HoYoLAB truncates percentages at one decimal, flat stats at supplied
	// precision. Reproduce the truncation itself instead of comparing against
	// a numeric interval: binary values such as 0.162 and 0.081 arrive just
	// below their decimal boundary and are consequently shown as 16.1%/8.0%.
	const shown = String(affix.display ?? raw).trim();
	const target = Number(shown.replace(/%$/, ""));
	const places = shown.replace(/%$/, "").split(".")[1]?.length ?? (ratio ? 1 : 0);
	const factor = 10 ** places;
	// Multiply once: `(value * 100) * factor` can round an immediately-below
	// boundary back up before Math.floor sees it.
	const sourceFactor = ratio ? 100 * factor : factor;
	return Number.isFinite(target) && Math.floor(value * sourceFactor) === Math.round(target * factor);
}

export function getRelicRollCandidates(affix: RelicAffixLike, rarity: number): RelicRollCandidate[] {
	const type = getSubStatType(affix);
	const config = type && rollTable[String(rarity)]?.[type];
	if (!config) return [];
	const supplied = providedCount(affix);
	if (supplied != null && (!Number.isInteger(supplied) || supplied < 1 || supplied > 6)) return [];
	if (affix.step !== undefined && (!Number.isInteger(affix.step) || affix.step < 0)) return [];
	if (supplied == null && affix.value == null && affix.display == null) return [];
	const candidates: RelicRollCandidate[] = [];
	const maxRolls = Math.max(1, 2 * rarity - 4);
	for (let rolls = 1; rolls <= maxRolls; rolls++) {
		if (supplied != null && supplied !== rolls) continue;
		for (let step = 0; step <= 2 * rolls; step++) {
			if (affix.step !== undefined && step !== affix.step) continue;
			if (matchesValue(affix, type!, config.base * rolls + config.step * step)) candidates.push({ rolls, step });
		}
	}
	return candidates;
}

function describe(affix: RelicAffixLike, selected: RelicRollCandidate, candidates: RelicRollCandidate[]): RelicRollCount {
	const provided = providedCount(affix) != null && affix.step !== undefined;
	return { ...selected, enhancements: selected.rolls - 1, candidates,
		source: provided ? "provided" : candidates.length === 1 ? "derived" : "estimated" };
}

/** Enumerate the whole relic; select one legal minimum-score combination.
 * Counts include initial lines; step sums quality tiers, never upgrades.
 * References: kel-z/HSR-Data tables; Fribbels relicRollGrader item constraints.
 */
export function analyzeRelicRolls(relic: RelicRollInput, weights: Readonly<Record<string, number>> = {}): RelicRollAnalysis {
	const affixes = relic.sub_affix ?? relic.properties ?? [];
	const rarity = relic.rarity ?? 5;
	const choices = affixes.map(affix => getRelicRollCandidates(affix, rarity));
	const validLevel = Number.isInteger(relic.level) && relic.level! >= 0 && relic.level! <= rarity * 3;
	const upgrades = validLevel ? Math.floor(relic.level! / 3) : 0;
	const starts = validLevel ? [rarity - 2, rarity - 1].filter(start => start >= 0 && Math.min(4, start + upgrades) === affixes.length) : [];
	const solutions: RelicRollCandidate[][] = [];
	const types = affixes.map(getSubStatType);
	if (affixes.length <= 4 && new Set(types).size === affixes.length && choices.every(c => c.length)) {
		const visit = (selected: RelicRollCandidate[], total: number) => {
			if (validLevel && !starts.some(start => total <= start + upgrades)) return;
			if (selected.length === affixes.length) {
				if (!validLevel || starts.some(start => total === start + upgrades)) solutions.push(selected);
				return;
			}
			for (const c of choices[selected.length]!) visit([...selected, c], total + c.rolls);
		};
		visit([], 0);
	}
	if (!solutions.length) return { affixes: affixes.map(() => unknown()), initialRolls: [], complete: false, estimated: false };
	const score = (s: RelicRollCandidate[]) => s.reduce((sum, c, i) => sum + (c.rolls + c.step * 0.1) * (weights[types[i]!] ?? 0), 0);
	// Stable tie-breaks: fewer rolls, lower quality, then enumeration order.
	solutions.sort((a, b) => score(a) - score(b) || a.reduce((n, c) => n + c.rolls, 0) - b.reduce((n, c) => n + c.rolls, 0) ||
		a.reduce((n, c) => n + c.step, 0) - b.reduce((n, c) => n + c.step, 0));
	const selected = solutions[0]!;
	return {
		affixes: affixes.map((affix, i) => describe(affix, selected[i]!, [...new Map(solutions.map(s => [`${s[i]!.rolls}:${s[i]!.step}`, s[i]!])).values()])),
		initialRolls: validLevel ? [...new Set(solutions.map(s => s.reduce((n, c) => n + c.rolls, 0) - upgrades))].sort() : [],
		complete: validLevel,
		estimated: solutions.length > 1 || !validLevel
	};
}

/** Compatibility helper. Production scoring/rendering use whole relics. */
export function getRelicSubAffixRollCount(affix: RelicAffixLike, rarity = 5): RelicRollCount {
	const choices = getRelicRollCandidates(affix, rarity);
	if (!choices.length) {
		const count = providedCount(affix);
		if (!getSubStatType(affix) && Number.isInteger(count) && count! >= 1 && count! <= 6) {
			return { rolls: count!, enhancements: count! - 1, step: null, source: "provided", candidates: [] };
		}
		return unknown();
	}
	return describe(affix, choices[0]!, choices);
}

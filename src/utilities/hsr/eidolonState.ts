export interface EidolonRankEntry {
	pos?: unknown;
	is_unlocked?: unknown;
}

const EIDOLON_COUNT = 6;

export function resolveEidolonUnlockedStates(
	rank: unknown,
	ranks?: readonly EidolonRankEntry[] | null
): boolean[] {
	if (
		Array.isArray(ranks) &&
		ranks.length === EIDOLON_COUNT &&
		ranks.every(
			entry =>
				entry !== null &&
				typeof entry === "object" &&
				typeof entry.is_unlocked === "boolean"
		)
	) {
		const orderedRanks = [...ranks];
		if (orderedRanks.every(entry => typeof entry.pos === "number" && Number.isFinite(entry.pos))) {
			orderedRanks.sort((a, b) => (a.pos as number) - (b.pos as number));
		}
		return orderedRanks.map(entry => entry.is_unlocked as boolean);
	}

	const normalizedRank =
		typeof rank === "number"
			? rank
			: typeof rank === "string" && rank.trim().length > 0
				? Number(rank)
				: Number.NaN;

	if (
		!Number.isInteger(normalizedRank) ||
		normalizedRank < 0 ||
		normalizedRank > EIDOLON_COUNT
	) {
		return Array.from({ length: EIDOLON_COUNT }, () => false);
	}

	return Array.from({ length: EIDOLON_COUNT }, (_, index) => index < normalizedRank);
}

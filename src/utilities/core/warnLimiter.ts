/**
 * Tiny in-memory rate limiter for repetitive log lines.
 * One line per key per window; the key map is capped (oldest evicted).
 */
const DEFAULT_WINDOW_MS = 6 * 60 * 60 * 1000;
const DEFAULT_MAX_ENTRIES = 5000;

export function createWarnLimiter(
	windowMs = DEFAULT_WINDOW_MS,
	maxEntries = DEFAULT_MAX_ENTRIES
) {
	// Map keeps insertion order; entries are re-inserted on each pass so the
	// first key is always the oldest.
	const last = new Map<string, number>();

	return {
		/** Returns true if the line may be logged now. */
		shouldLog(key: string, now = Date.now()): boolean {
			const prev = last.get(key);
			if (prev !== undefined && now - prev < windowMs) return false;
			last.delete(key);
			last.set(key, now);
			while (last.size > maxEntries) {
				const oldest = last.keys().next().value;
				if (oldest === undefined) break;
				last.delete(oldest);
			}
			return true;
		},
		size: () => last.size
	};
}

const shared = createWarnLimiter();

/** console.warn at most once per 6h for the same user id + kind. */
export function limitedWarn(userId: string, kind: string, message: string) {
	if (shared.shouldLog(`${userId}\u0000${kind}`)) console.warn(message);
}

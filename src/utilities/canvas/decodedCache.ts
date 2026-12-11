/**
 * Bounded cache for decoded images (or values that hold them).
 *
 * A decoded @napi-rs/canvas Image keeps width * height * 4 bytes of native
 * memory that V8 does not count, so a plain Map of Images grows the process by
 * that much per entry and never gives it back (one record-card cutout is about
 * 6 MB). Entries here are bounded by decoded bytes, dropped after `idleMs`
 * without use, and optionally reloaded after `maxAgeMs`. In-flight loads are
 * shared; a load that throws is not kept.
 */
export interface DecodedCacheOptions<V> {
	/** Budget for the decoded bytes of loaded values; the newest entry is always kept. */
	maxBytes: number;
	/** Drop an entry nobody asked for in this long. */
	idleMs: number;
	/** Reload an entry this long after it was loaded, even if it is in use. */
	maxAgeMs?: number;
	/** Decoded bytes a loaded value holds. */
	sizeOf: (value: V) => number;
}

export interface DecodedCache<V> {
	get(key: string, load: () => Promise<V> | V): Promise<V>;
	/** The cached promise for `key`, without touching its LRU position. */
	peek(key: string): Promise<V> | undefined;
	delete(key: string): void;
	clear(): void;
	readonly bytes: number;
	readonly size: number;
}

interface Entry<V> {
	promise: Promise<V>;
	size: number;
	loadedAt: number;
	usedAt: number;
}

/** Decoded bytes of an Image-like value (0 for null / missing). */
export const imageBytes = (
	image: { width: number; height: number } | null | undefined
) => (image ? Math.max(0, image.width * image.height * 4) : 0);

const sweepers = new Set<() => void>();
const all = new Set<DecodedCache<unknown>>();
let sweepTimer: ReturnType<typeof setInterval> | undefined;
const SWEEP_EVERY_MS = 60_000;

/** Decoded bytes held by every cache made here (for the memory log). */
export function decodedCacheBytes(): number {
	let total = 0;
	for (const cache of all) total += cache.bytes;
	return total;
}

function startSweeping(sweep: () => void) {
	sweepers.add(sweep);
	if (sweepTimer) return;
	sweepTimer = setInterval(() => {
		for (const run of sweepers) run();
	}, SWEEP_EVERY_MS);
	sweepTimer.unref?.();
}

export function createDecodedCache<V>(
	options: DecodedCacheOptions<V>
): DecodedCache<V> {
	// Insertion order = LRU order (hits move to the end).
	const entries = new Map<string, Entry<V>>();
	let bytes = 0;

	const drop = (key: string) => {
		const entry = entries.get(key);
		if (!entry) return;
		bytes -= entry.size;
		entries.delete(key);
	};
	const evict = () => {
		while (bytes > options.maxBytes && entries.size > 1)
			drop(entries.keys().next().value!);
	};
	const sweep = () => {
		const now = Date.now();
		for (const [key, entry] of entries) {
			if (now - entry.usedAt >= options.idleMs) drop(key);
		}
	};
	startSweeping(sweep);

	const cache: DecodedCache<V> = {
		get(key, load) {
			const now = Date.now();
			const hit = entries.get(key);
			if (hit) {
				if (
					!options.maxAgeMs ||
					now - hit.loadedAt < options.maxAgeMs
				) {
					hit.usedAt = now;
					entries.delete(key);
					entries.set(key, hit);
					return hit.promise;
				}
				drop(key);
			}
			const entry: Entry<V> = {
				promise: undefined as unknown as Promise<V>,
				size: 0,
				loadedAt: now,
				usedAt: now
			};
			entry.promise = Promise.resolve()
				.then(load)
				.then(
					value => {
						if (entries.get(key) === entry) {
							entry.size = options.sizeOf(value);
							bytes += entry.size;
							evict();
						}
						return value;
					},
					error => {
						if (entries.get(key) === entry) drop(key);
						throw error;
					}
				);
			entries.set(key, entry);
			return entry.promise;
		},
		peek: key => entries.get(key)?.promise,
		delete: drop,
		clear() {
			entries.clear();
			bytes = 0;
		},
		get bytes() {
			return bytes;
		},
		get size() {
			return entries.size;
		}
	};
	all.add(cache as DecodedCache<unknown>);
	return cache;
}

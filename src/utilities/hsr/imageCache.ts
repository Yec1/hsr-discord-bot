import { loadImage } from "@napi-rs/canvas";
import {
	createDecodedCache,
	imageBytes
} from "../canvas/decodedCache.js";

// Bounded by decoded bytes (a forgotten-hall or pool background is 4-13 MB once decoded) and
// emptied when no card has been drawn for a while.
const cache = createDecodedCache<any>({
	maxBytes: 64 * 1024 * 1024,
	idleMs: 10 * 60_000,
	sizeOf: imageBytes
});

// ponytail: one bounded process-wide cache; split by renderer only if eviction contention is measured.
export function getSharedImage(path: string): Promise<any> {
	// a failed load is not kept, so the next call retries
	return cache.get(path, () => loadImage(path));
}

export function clearSharedImageCache(): void {
	cache.clear();
}

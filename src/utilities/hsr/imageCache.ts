import { loadImage } from "@napi-rs/canvas";
import { LruCache } from "./lruCache.js";

const MAX_ENTRIES = 40;
const cache = new LruCache<string, Promise<any>>(MAX_ENTRIES);

// ponytail: one bounded process-wide cache; split by renderer only if eviction contention is measured.
export function getSharedImage(path: string): Promise<any> {
	const cached = cache.get(path);
	if (cached) return cached;

	const pending: Promise<any> = loadImage(path).catch(error => {
		// a failed load must not stay cached as a rejected promise
		if (cache.get(path) === pending) cache.delete(path);
		throw error;
	});
	cache.set(path, pending);
	return pending;
}

export function clearSharedImageCache(): void {
	cache.clear();
}

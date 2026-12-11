import {
	createDecodedCache,
	decodedCacheBytes,
	imageBytes
} from "../src/utilities/canvas/decodedCache";

const img = (w: number, h = 1) => ({ width: w, height: h });

describe("decoded image cache", () => {
	afterEach(() => jest.useRealTimers());

	it("serves repeats from memory and shares in-flight loads", async () => {
		const cache = createDecodedCache({
			maxBytes: 1000,
			idleMs: 60_000,
			sizeOf: imageBytes
		});
		const load = jest.fn(async () => img(10));
		const [a, b] = await Promise.all([
			cache.get("x", load),
			cache.get("x", load)
		]);
		const c = await cache.get("x", load);
		expect(a).toBe(b);
		expect(c).toBe(a);
		expect(load).toHaveBeenCalledTimes(1);
		expect(cache.bytes).toBe(40);
	});

	it("evicts least recently used entries past the byte budget, always keeping the newest", async () => {
		const cache = createDecodedCache({
			maxBytes: 100,
			idleMs: 60_000,
			sizeOf: imageBytes
		});
		await cache.get("a", async () => img(10)); // 40 bytes
		await cache.get("b", async () => img(10)); // 80
		await cache.get("a", async () => img(99)); // hit: a becomes most recent
		await cache.get("c", async () => img(10)); // 120 > 100: drop b (least recent)
		expect(cache.peek("b")).toBeUndefined();
		expect(cache.peek("a")).toBeDefined();
		expect(cache.peek("c")).toBeDefined();
		expect(cache.bytes).toBe(80);
		await cache.get("huge", async () => img(1000)); // alone over budget: kept, others dropped
		expect(cache.size).toBe(1);
		expect(cache.peek("huge")).toBeDefined();
	});

	it("does not keep a load that failed", async () => {
		const cache = createDecodedCache({
			maxBytes: 1000,
			idleMs: 60_000,
			sizeOf: imageBytes
		});
		await expect(
			cache.get("x", async () => {
				throw new Error("nope");
			})
		).rejects.toThrow("nope");
		expect(cache.size).toBe(0);
		await expect(cache.get("x", async () => img(1))).resolves.toEqual(
			img(1)
		);
	});

	it("drops entries nobody asked for within idleMs", async () => {
		jest.useFakeTimers();
		// Fresh module so its shared sweep interval runs on the fake clock.
		let fresh!: typeof import("../src/utilities/canvas/decodedCache");
		jest.isolateModules(() => {
			fresh = require("../src/utilities/canvas/decodedCache");
		});
		const cache = fresh.createDecodedCache({
			maxBytes: 1000,
			idleMs: 5 * 60_000,
			sizeOf: imageBytes
		});
		await cache.get("old", async () => img(1));
		jest.advanceTimersByTime(4 * 60_000);
		await cache.get("fresh", async () => img(1));
		jest.advanceTimersByTime(2 * 60_000); // old idle 6 min, fresh 2 min; the sweep runs every minute
		expect(cache.peek("old")).toBeUndefined();
		expect(cache.peek("fresh")).toBeDefined();
		expect(cache.bytes).toBe(4);
	});

	it("reloads after maxAgeMs even while in use", async () => {
		jest.useFakeTimers();
		const cache = createDecodedCache({
			maxBytes: 1000,
			idleMs: 60 * 60_000,
			maxAgeMs: 20 * 60_000,
			sizeOf: imageBytes
		});
		const load = jest.fn(async () => img(1));
		await cache.get("x", load);
		jest.advanceTimersByTime(10 * 60_000);
		await cache.get("x", load);
		expect(load).toHaveBeenCalledTimes(1);
		jest.advanceTimersByTime(11 * 60_000);
		await cache.get("x", load);
		expect(load).toHaveBeenCalledTimes(2);
	});

	it("reports the bytes held by every cache", async () => {
		const before = decodedCacheBytes();
		const cache = createDecodedCache({
			maxBytes: 1000,
			idleMs: 60_000,
			sizeOf: imageBytes
		});
		await cache.get("x", async () => img(5, 2));
		expect(decodedCacheBytes() - before).toBe(40);
		cache.clear();
		expect(decodedCacheBytes()).toBe(before);
	});
});

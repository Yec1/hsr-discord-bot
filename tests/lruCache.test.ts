import { LruCache } from "@/utilities/hsr/lruCache.js";

describe("LruCache", () => {
	it("rejects an invalid cap", () => {
		expect(() => new LruCache(0)).toThrow(RangeError);
	});

	it("never exceeds the cap and evicts the oldest first", () => {
		const c = new LruCache<string, number>(3);
		for (const [i, k] of ["a", "b", "c", "d"].entries()) c.set(k, i);
		expect(c.size).toBe(3);
		expect(c.keys()).toEqual(["b", "c", "d"]);
	});

	it("get refreshes recency", () => {
		const c = new LruCache<string, number>(3);
		c.set("a", 1);
		c.set("b", 2);
		c.set("c", 3);
		expect(c.get("a")).toBe(1);
		c.set("d", 4);
		expect(c.has("b")).toBe(false);
		expect(c.keys()).toEqual(["c", "a", "d"]);
	});

	it("set on an existing key refreshes recency without growing", () => {
		const c = new LruCache<string, number>(2);
		c.set("a", 1);
		c.set("b", 2);
		c.set("a", 10);
		c.set("c", 3);
		expect(c.keys()).toEqual(["a", "c"]);
		expect(c.get("a")).toBe(10);
	});

	it("delete and clear work, get of a missing key is undefined", () => {
		const c = new LruCache<string, number>(2);
		c.set("a", 1);
		expect(c.delete("a")).toBe(true);
		expect(c.delete("a")).toBe(false);
		expect(c.get("a")).toBeUndefined();
		c.set("b", 2);
		c.clear();
		expect(c.size).toBe(0);
	});
});

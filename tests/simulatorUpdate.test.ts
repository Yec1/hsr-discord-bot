import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import axios from "axios";
import { SimulatorStore } from "../src/utilities/hsr/simulator/store";
import {
	refreshCatalog,
	mergeCatalog,
	nextRefresh,
	type RefreshSources
} from "../src/utilities/hsr/simulator/update";
import {
	readCalendarAccount,
	fetchOfficialCalendar
} from "../src/utilities/hsr/simulator/calendar";
import type { SimCatalog } from "../src/utilities/hsr/simulator/types";
import type { OfficialCache } from "../src/utilities/hsr/simulator/catalog";

const seed: SimCatalog = JSON.parse(
	readFileSync("src/assets/data/simulator/catalog.json", "utf8")
);
const calendar: OfficialCache = JSON.parse(
	readFileSync("src/assets/data/simulator/official-pools.json", "utf8")
);
const unavailable = async (): Promise<never> => {
	throw new Error("offline");
};
const sources = (): RefreshSources => ({
	source: unavailable,
	resources: unavailable,
	schedule: unavailable,
	calendar: async () => calendar,
	artwork: async () => true
});
let dir: string, store: SimulatorStore;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "hsr-simulator-update-"));
	store = new SimulatorStore(
		join(dir, "sim.sqlite"),
		join(dir, "unused.sqlite")
	);
	const old = structuredClone(seed);
	old.banners = old.banners.filter(b => b.version !== "4.6");
	delete old.items["1503"];
	delete old.items["23055"];
	store.publish(old);
});
afterEach(() => {
	store.close();
	rmSync(dir, { recursive: true, force: true });
});

test("official refresh continues when the historical catalog and resource sites are unavailable", async () => {
	await refreshCatalog(store, sources());
	const next = store.getMeta<SimCatalog>("catalog")!;
	expect(
		next.banners.some(b => b.version === "4.6" && b.up5.includes("1503"))
	).toBe(true);
	expect(store.getMeta("official-calendar")).toEqual(calendar);
	expect(store.getMeta<any>("refresh").calendarUpdatedAt).toEqual(
		expect.any(Number)
	);
	expect(store.getMeta<any>("refresh").nextAttempt).toBeLessThanOrEqual(
		Date.now() + 15 * 60_000
	);
});
test("missing upcoming artwork keeps other banners and metadata while scheduling an automatic retry", async () => {
	await refreshCatalog(store, {
		...sources(),
		artwork: async item => item.id !== "23055"
	});
	const next = store.getMeta<SimCatalog>("catalog")!;
	expect(next.items["23055"]!.artworkPending).toBe(true);
	expect(next.items["1503"]!.artworkPending).toBeUndefined();
	expect(
		next.banners.some(b => b.version === "4.6" && b.up5.includes("23055"))
	).toBe(true);
	expect(store.getMeta<any>("refresh").pendingArtwork).toEqual(["23055"]);
	await refreshCatalog(store, sources());
	expect(
		store.getMeta<SimCatalog>("catalog")!.items["23055"]!.artworkPending
	).toBeUndefined();
});
test("malformed third-party data cannot block the official calendar", async () => {
	await refreshCatalog(store, {
		...sources(),
		source: async () => ({
			characters: [],
			lightcones: [],
			banners: [],
			events: []
		})
	});
	expect(
		store
			.getMeta<SimCatalog>("catalog")!
			.banners.some(b => b.up5.includes("1503"))
	).toBe(true);
	expect(store.getMeta<any>("refresh").error).toContain(
		"historical catalog format changed"
	);
});
test("total source failure retains the published catalog and releases the refresh lock", async () => {
	const previous = store.getMeta("catalog");
	const spy = jest.spyOn(console, "error").mockImplementation(() => {});
	try {
		await refreshCatalog(store, { ...sources(), calendar: unavailable });
		expect(store.getMeta("catalog")).toEqual(previous);
		expect(store.lock("catalog-refresh", "next", 1000)).toBe(true);
	} finally {
		spy.mockRestore();
	}
});
test("a later complete roster upgrades an inherited snapshot instead of duplicating it", () => {
	const previous = structuredClone(seed),
		incoming = structuredClone(seed);
	previous.banners[0]!.inheritedFrom = "1.0";
	previous.banners[0]!.pool4 = ["1001"];
	const result = mergeCatalog(previous, incoming);
	expect(result.banners).toHaveLength(previous.banners.length);
	expect(result.banners[0]!.pool4).toEqual(incoming.banners[0]!.pool4);
	expect(result.banners[0]!.inheritedFrom).toBeUndefined();
});
test("the scheduled refresh wakes at a banner start before the six-hour interval", () => {
	const now = Date.now();
	const c = {
		...seed,
		banners: [
			{ ...seed.banners[0]!, start: now + 60_000, end: now + 120_000 }
		]
	};
	expect(nextRefresh(c, now)).toBe(now + 60_000);
});
test("calendar credentials come only from the configured binding and are read without modifying accounts", async () => {
	const path = join(dir, "accounts.sqlite"),
		db = new Database(path);
	db.exec("CREATE TABLE json (ID TEXT PRIMARY KEY, json TEXT)");
	const id = "123456789012345678",
		value = JSON.stringify({
			account: [{ uid: "800000001", cookie: "ltuid_v2=1; test=secret" }]
		});
	db.prepare("INSERT INTO json VALUES (?, ?)").run(id, value);
	expect(await readCalendarAccount(id, path)).toEqual({
		uid: "800000001",
		cookie: "ltuid_v2=1; test=secret"
	});
	expect(
		(db.prepare("SELECT json FROM json WHERE ID = ?").get(id) as any).json
	).toBe(value);
	await expect(
		readCalendarAccount("999999999999999999", path)
	).rejects.toThrow("no valid binding");
	db.close();
});
test("the scheduled calendar query refreshes all locales and stores only public pool fields", async () => {
	const spy = jest
		.spyOn(axios, "get")
		.mockResolvedValue({
			data: {
				retcode: 0,
				data: {
					cur_game_version: "4.6",
					avatar_card_pool_list: [],
					equip_card_pool_list: [],
					private_activity: "must not persist"
				}
			}
		});
	try {
		const result = await fetchOfficialCalendar(
			"123456789012345678",
			async () => ({ cookie: "fake-cookie", uid: "800000001" })
		);
		expect(Object.keys(result)).toEqual(["tw", "cn", "en"]);
		expect(spy).toHaveBeenCalledTimes(3);
		expect(result.tw!.data).toEqual({
			cur_game_version: "4.6",
			avatar_card_pool_list: [],
			equip_card_pool_list: []
		});
		expect(JSON.stringify(result)).not.toContain("fake-cookie");
	} finally {
		spy.mockRestore();
	}
});
test("network and authentication failures reject safely without leaking request credentials", async () => {
	const spy = jest
		.spyOn(axios, "get")
		.mockRejectedValue(new Error("sensitive-request-cookie"));
	try {
		await expect(
			fetchOfficialCalendar("123456789012345678", async () => ({
				cookie: "fake-cookie",
				uid: "800000001"
			}))
		).rejects.toThrow(
			"Official calendar refresh failed (tw); check the configured account binding"
		);
	} finally {
		spy.mockRestore();
	}
});

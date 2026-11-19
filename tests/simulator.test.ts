import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import {
	defaultRules,
	emptyPool,
	emptyUser,
	fiveChance,
	simulate,
	validateRules
} from "../src/utilities/hsr/simulator/engine";
import { SimulatorStore } from "../src/utilities/hsr/simulator/store";
import {
	validateCatalog,
	applyOfficial,
	availableBanners,
	buildCatalog,
	localResources
} from "../src/utilities/hsr/simulator/catalog";
import type {
	RawSource,
	OfficialCache
} from "../src/utilities/hsr/simulator/catalog";
import { applyPublicSchedule } from "../src/utilities/hsr/simulator/schedule";
import { LIGHT_CONE_CHARACTERS } from "../src/utilities/hsr/simulator/pairs";
import type {
	SimCatalog,
	SimBanner
} from "../src/utilities/hsr/simulator/types";

const catalog: SimCatalog = JSON.parse(
	readFileSync("src/assets/data/simulator/catalog.json", "utf8")
);
const character = catalog.banners.find(
	b => b.version === "4.5" && b.kind === "character" && b.up5.includes("1513")
)!;
const lightcone = catalog.banners.find(
	b => b.version === "4.5" && b.kind === "lightcone"
)!;
const rng = (...values: number[]) => {
	let i = 0;
	return () => values[i++] ?? 0.9;
};

describe("simulator engine", () => {
	test("catalog includes current, historical, collaboration and selectable pools", () => {
		expect(() => validateCatalog(catalog)).not.toThrow();
		for (const kind of [
			"character",
			"lightcone",
			"standard",
			"beginner",
			"collab-character",
			"collab-lightcone"
		])
			expect(catalog.banners.some(b => b.kind === kind)).toBe(true);
		expect(catalog.banners.some(b => b.selectable)).toBe(true);
		expect(character.up4).toEqual(["1108", "1109", "1210"]);
		expect(character.pool4).not.toContain("21066");
	});
	test("soft pity never drops below base and hard pity is exact", () => {
		for (const kind of ["character", "lightcone"] as const) {
			const rules = defaultRules(kind);
			expect(fiveChance(rules.soft5 - 2, rules)).toBe(rules.base5);
			expect(fiveChance(rules.soft5 - 1, rules)).toBeGreaterThan(
				rules.base5
			);
			expect(fiveChance(rules.hard5 - 2, rules)).toBeLessThan(1);
			expect(fiveChance(rules.hard5 - 1, rules)).toBe(1);
		}
	});
	test("losing UP guarantees the next five-star and resets the guarantee", () => {
		const initial = emptyUser();
		const lost = simulate(
			catalog,
			character,
			initial,
			"standard",
			1,
			rng(0, 0.99, 0)
		);
		expect(lost.pulls[0]!.up).toBe(false);
		expect(lost.state.guarantee5).toBe(true);
		const won = simulate(
			catalog,
			character,
			lost.user,
			"standard",
			1,
			rng(0, 0)
		);
		expect(won.pulls[0]!.item.id).toBe("1513");
		expect(won.state.guarantee5).toBe(false);
		expect(initial.standard.pools).toEqual({});
	});
	test("four-star probability is an additional interval, not subtracted by five-star rate", () => {
		const result = simulate(
			catalog,
			character,
			emptyUser(),
			"standard",
			1,
			rng(0.055, 0, 0)
		);
		expect(result.pulls[0]!.item.rarity).toBe(4);
	});
	test("five-star takes precedence, deferred four-star is awarded next", () => {
		const user = emptyUser();
		user.standard.pools.character = { ...emptyPool(), pity5: 89, pity4: 9 };
		const five = simulate(
			catalog,
			character,
			user,
			"standard",
			1,
			rng(0.99, 0, 0)
		);
		expect(five.pulls[0]!.item.rarity).toBe(5);
		expect(five.state.pity4).toBe(10);
		const four = simulate(
			catalog,
			character,
			five.user,
			"standard",
			1,
			rng(0.99, 0, 0)
		);
		expect(four.pulls[0]!.item.rarity).toBe(4);
		expect(four.state.pity4).toBe(0);
	});
	test("pity is shared within a kind but not across kinds or modes", () => {
		const first = simulate(
			catalog,
			character,
			emptyUser(),
			"standard",
			1,
			() => 0.9
		);
		const nextBanner = catalog.banners.find(
			b =>
				b.kind === "character" && b.id !== character.id && !b.selectable
		)!;
		const second = simulate(
			catalog,
			nextBanner,
			first.user,
			"standard",
			1,
			() => 0.9
		);
		expect(second.state.pity5).toBe(2);
		expect(
			simulate(catalog, lightcone, second.user, "standard", 1, () => 0.9)
				.state.pity5
		).toBe(1);
		expect(
			simulate(catalog, character, second.user, "custom", 1, () => 0.9)
				.state.pity5
		).toBe(1);
	});
	test("inventory tracks duplicates within ten-pull and keeps E6/overflow counts", () => {
		const user = emptyUser();
		user.custom.settings.character = {
			...defaultRules("character"),
			base5: 0.949,
			soft5: 1,
			hard5: 1,
			up5: 1
		};
		const result = simulate(
			catalog,
			character,
			user,
			"custom",
			10,
			() => 0
		);
		expect(result.pulls.map(p => p.owned)).toEqual([
			1, 2, 3, 4, 5, 6, 7, 8, 9, 10
		]);
		expect(result.pulls[6]!.eidolon).toBe(true);
		expect(result.pulls[7]!.eidolon).toBe(false);
		expect(result.pulls[6]!.starlight).toBe(40);
		expect(result.pulls[7]!.starlight).toBe(100);
		expect(result.pulls.filter(p => p.new)).toHaveLength(1);
	});
	test("beginner is ten-only, ends at 50 and guarantees at least one five-star", () => {
		const banner = catalog.banners.find(b => b.kind === "beginner")!;
		let user = emptyUser();
		expect(() => simulate(catalog, banner, user, "standard", 1)).toThrow();
		for (let i = 0; i < 5; i++)
			user = simulate(
				catalog,
				banner,
				user,
				"standard",
				10,
				() => 0.999
			).user;
		expect(user.standard.pools.beginner?.fiveCount).toBe(1);
		expect(() => simulate(catalog, banner, user, "standard", 10)).toThrow();
	});
	test("selectable banners require a valid target and retain guarantees when switching", () => {
		const banner = catalog.banners.find(b => b.selectable)!;
		expect(() =>
			simulate(catalog, banner, emptyUser(), "standard", 1)
		).toThrow();
		const user = emptyUser();
		user.standard.pools[banner.group] = {
			...emptyPool(),
			guarantee5: true
		};
		const result = simulate(
			catalog,
			banner,
			user,
			"standard",
			1,
			() => 0,
			banner.up5[1]
		);
		expect(result.pulls[0]!.item.id).toBe(banner.up5[1]);
	});
	test("newer non-UP selections cannot leak into historical versions", () => {
		const user = emptyUser();
		user.standard.nonUp = [
			"1102",
			"1205",
			"1208",
			"1221",
			"1302",
			"1006",
			"1003"
		];
		const old = catalog.banners.find(
			b => b.version === "1.0" && b.kind === "character"
		)!;
		const result = simulate(
			catalog,
			old,
			user,
			"standard",
			1,
			rng(0, 0.99, 0)
		);
		expect(old.pool5).toContain(result.pulls[0]!.item.id);
	});
	test("rules reject NaN, fractional/negative pity and impossible rates", () => {
		for (const overrides of [
			{ base5: NaN },
			{ soft5: -1 },
			{ hard5: 1.5 },
			{ up5: 2 },
			{ base5: 0.99 }
		])
			expect(() =>
				validateRules({ ...defaultRules("character"), ...overrides })
			).toThrow();
	});
	test("catalog validation rejects missing references, duplicate IDs and unsupported rules", () => {
		for (const mutate of [
			(c: SimCatalog) => {
				delete c.items[character.up5[0]!];
			},
			(c: SimCatalog) => {
				c.banners.push(c.banners[0]!);
			},
			(c: SimCatalog) => {
				(c.banners[0] as any).rules = "unknown";
			}
		]) {
			const bad = structuredClone(catalog);
			mutate(bad);
			expect(() => validateCatalog(bad)).toThrow();
		}
	});
	test("old pools exclude newer four-star and three-star additions", () => {
		const old = catalog.banners.find(b => b.id === "1.0-standard")!;
		expect(old.pool4).not.toContain("1301");
		expect(old.pool3).not.toContain("20021");
		expect(
			catalog.banners.find(b => b.id === "3.0-standard")!.pool3
		).not.toContain("20023");
	});
});

describe("simulator persistence", () => {
	let dir: string, store: SimulatorStore;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "hsr-simulator-"));
		store = new SimulatorStore(
			join(dir, "sim.sqlite"),
			join(dir, "old.sqlite")
		);
	});
	afterEach(() => {
		store.close();
		rmSync(dir, { recursive: true, force: true });
	});
	test("duplicate interaction settles exactly once across connections and restart", () => {
		const first = store.pull(
			"user",
			"request",
			catalog,
			character,
			"standard",
			10,
			undefined,
			() => 0.9
		);
		const other = new SimulatorStore(join(dir, "sim.sqlite"));
		expect(
			other.pull("user", "request", catalog, character, "standard", 10)
		).toEqual(first);
		expect(other.getUser("user").standard.pools.character?.total).toBe(10);
		other.close();
		store.close();
		store = new SimulatorStore(join(dir, "sim.sqlite"));
		expect(store.getResult("request", "user")).toEqual(first);
		expect(store.getResult("request", "other")).toBeNull();
	});
	test("repeat controls are consumed across connections and restart without delaying the next result", () => {
		store.pull("user", "first", catalog, character, "standard", 1);
		const other = new SimulatorStore(join(dir, "sim.sqlite"));
		try {
			expect(
				store.continuePull("user", "first", "next", catalog, 10)?.state
					.total
			).toBe(11);
			expect(
				other.continuePull("user", "first", "duplicate", catalog, 1)
			).toBeNull();
			expect(other.getUser("user").standard.pools.character?.total).toBe(
				11
			);
		} finally {
			other.close();
		}
		store.close();
		store = new SimulatorStore(join(dir, "sim.sqlite"));
		expect(
			store.continuePull("user", "first", "late", catalog, 1)
		).toBeNull();
		expect(
			store.continuePull("user", "next", "third", catalog, 1)?.state.total
		).toBe(12);
	});

	test("a failed repeat leaves its original controls and user state available", () => {
		const parent = store.pull(
			"user",
			"first",
			catalog,
			character,
			"standard",
			1
		);
		const before = store.getUser("user");
		const unavailable = structuredClone(catalog);
		unavailable.items[character.up5[0]!]!.artworkPending = true;
		expect(() =>
			store.continuePull("user", "first", "failed", unavailable, 10)
		).toThrow();
		expect(store.getResult("first", "user")).toEqual(parent);
		expect(store.getResult("failed", "user")).toBeNull();
		expect(store.getUser("user")).toEqual(before);
		expect(() =>
			store.continuePull("other", "first", "foreign", catalog, 10)
		).toThrow();
		expect(
			store.continuePull("user", "first", "retry", catalog, 10)?.state
				.total
		).toBe(11);
	});

	test("old simulation is archived once, new state is empty, real records remain intact", () => {
		const db = new Database(join(dir, "old.sqlite"));
		db.exec("CREATE TABLE json (ID TEXT PRIMARY KEY, json TEXT)");
		const old = {
			sim: { pityFive: 89, dataBank: { seele: 6 } },
			warpHistory: { real: "untouched" }
		};
		db.prepare("INSERT INTO json VALUES (?, ?)").run(
			"user",
			JSON.stringify(old)
		);
		expect(store.getUser("user")).toEqual(emptyUser());
		store.pull(
			"user",
			"one",
			catalog,
			character,
			"standard",
			1,
			undefined,
			() => 0.9
		);
		expect(store.getUser("user").standard.pools.character?.total).toBe(1);
		expect(
			JSON.parse(
				(
					store.db
						.prepare("SELECT legacy FROM users WHERE id = ?")
						.get("user") as any
				).legacy
			)
		).toEqual(old.sim);
		expect(
			JSON.parse(
				(
					db
						.prepare("SELECT json FROM json WHERE ID = ?")
						.get("user") as any
				).json
			)
		).toEqual(old);
		db.close();
	});
	test("failed engine transaction cannot partially update state", () => {
		store.getUser("user");
		expect(() =>
			store.pull(
				"user",
				"bad",
				catalog,
				character,
				"standard",
				10,
				undefined,
				() => NaN
			)
		).toThrow();
		expect(store.getUser("user")).toEqual(emptyUser());
		expect(store.getResult("bad", "user")).toBeNull();
	});
	test("a saved result can be recovered but new pulls cannot bypass pair availability", () => {
		const next = structuredClone(catalog);
		const banner = next.banners.find(
			b => b.version === "4.6" && b.up5.includes("23058")
		)!;
		const saved = store.pull(
			"user",
			"original",
			next,
			banner,
			"standard",
			1,
			undefined,
			() => 0.9
		);
		const before = store.getUser("user");
		next.items["1505"]!.artworkPending = true;
		expect(
			store.pull("user", "original", next, banner, "standard", 1)
		).toEqual(saved);
		expect(() =>
			store.pull("user", "again", next, banner, "standard", 10)
		).toThrow("paired character");
		expect(store.getUser("user")).toEqual(before);
		expect(store.getResult("again", "user")).toBeNull();
	});
	test("locks are exclusive across connections and token protected", () => {
		const other = new SimulatorStore(join(dir, "sim.sqlite"));
		expect(store.lock("update", "a", 10000)).toBe(true);
		expect(other.lock("update", "b", 10000)).toBe(false);
		other.unlock("update", "b");
		expect(other.lock("update", "b", 10000)).toBe(false);
		store.unlock("update", "a");
		expect(other.lock("update", "b", 10000)).toBe(true);
		other.close();
	});
	test("settings preserve zero and only update selected custom category", () => {
		store.settings(
			"user",
			"lightcone",
			{ ...defaultRules("lightcone"), base5: 0, up5: 0 },
			0,
			false
		);
		expect(store.getUser("user").custom.settings.lightcone?.base5).toBe(0);
		expect(store.getUser("user").standard).toEqual(emptyUser().standard);
	});
	test("invalid updates leave the published catalog intact", () => {
		store.publish(catalog);
		const bad = structuredClone(catalog);
		bad.banners[0]!.pool3 = [];
		expect(() => store.publish(bad)).toThrow();
		expect(store.getMeta("catalog")).toEqual(catalog);
	});
	test("300-pull reward is separate per mode and can be claimed only once", () => {
		const standard = catalog.banners.find(b => b.id === "4.5-standard")!;
		expect(() =>
			store.claimStandard("user", "standard", "1003", standard.pool5)
		).toThrow();
		for (let i = 0; i < 30; i++)
			store.pull(
				"user",
				String(i),
				catalog,
				standard,
				"standard",
				10,
				undefined,
				() => 0.9
			);
		expect(store.claimStandard("user", "standard", "1003", ["1003"])).toBe(
			1
		);
		expect(() =>
			store.claimStandard("user", "standard", "1003", ["1003"])
		).toThrow();
		expect(() =>
			store.claimStandard("user", "custom", "1003", ["1003"])
		).toThrow();
	});
});

describe("catalog source adapters", () => {
	test.each([
		[false, false, true, true],
		[false, true, true, false],
		[true, false, false, false],
		[true, true, false, false]
	])(
		"pair readiness: character pending=%s, cone pending=%s",
		(characterPending, conePending, characterOpen, coneOpen) => {
			const sample = structuredClone(catalog);
			sample.items["1503"]!.artworkPending = characterPending;
			sample.items["23055"]!.artworkPending = conePending;
			const available = availableBanners(
				sample,
				Date.parse("2026-09-27")
			);
			const has = (id: string) =>
				available.some(b => b.version === "4.6" && b.up5.includes(id));
			expect(has("1503")).toBe(characterOpen);
			expect(has("23055")).toBe(coneOpen);
			for (const id of ["1505", "23058", "1507", "23059"])
				expect(has(id)).toBe(true);
		}
	);
	test.each(["missing-item", "missing-banner", "other-phase"])(
		"another ready character cannot unlock a cone whose pair is %s",
		reason => {
			const sample = structuredClone(catalog);
			if (reason === "missing-item") delete sample.items["1505"];
			else if (reason === "missing-banner")
				sample.banners = sample.banners.filter(
					b => !(b.version === "4.6" && b.up5.includes("1505"))
				);
			else
				sample.banners.find(
					b => b.version === "4.6" && b.up5.includes("1505")
				)!.phase = 99;
			const available = availableBanners(sample);
			expect(
				available.some(
					b => b.version === "4.6" && b.up5.includes("23058")
				)
			).toBe(false);
			expect(
				available.some(
					b => b.version === "4.6" && b.up5.includes("23059")
				)
			).toBe(true);
		}
	);
	test("all existing event cones have explicit pairs and remain available when artwork is ready", () => {
		const sample = structuredClone(catalog);
		for (const item of Object.values(sample.items))
			delete item.artworkPending;
		const available = new Set(availableBanners(sample).map(b => b.id));
		for (const b of sample.banners.filter(b =>
			b.kind.endsWith("lightcone")
		)) {
			for (const id of b.up5) {
				expect(LIGHT_CONE_CHARACTERS[id]).toBeDefined();
				expect(sample.items[LIGHT_CONE_CHARACTERS[id]!]!.kind).toBe(
					"character"
				);
			}
			expect(available.has(b.id)).toBe(true);
		}
	});
	test("an unmapped new cone waits for its pair without blocking character banners", () => {
		const sample = structuredClone(catalog);
		const b = sample.banners.find(
			b => b.version === "4.6" && b.up5.includes("23058")
		)!;
		sample.items["29999"] = { ...sample.items["23058"]!, id: "29999" };
		b.up5 = ["29999"];
		const available = availableBanners(sample);
		expect(available.some(candidate => candidate.id === b.id)).toBe(false);
		expect(
			available.some(
				candidate =>
					candidate.version === "4.6" &&
					candidate.up5.includes("1505")
			)
		).toBe(true);
	});
	test("collaboration pairs are independent too", () => {
		const sample = structuredClone(catalog);
		sample.items["1508"]!.artworkPending = true;
		const available = availableBanners(sample);
		for (const id of ["1508", "23061"])
			expect(
				available.some(b => b.version === "4.5" && b.up5.includes(id))
			).toBe(false);
		for (const id of ["1509", "23062"])
			expect(
				available.some(b => b.version === "4.5" && b.up5.includes(id))
			).toBe(true);
	});
	test("a missing light cone does not block complete character or other light cone banners", () => {
		const sample = structuredClone(catalog);
		sample.items["23055"]!.artworkPending = true;
		const available = availableBanners(sample, Date.parse("2026-09-27"));
		for (const id of ["1503", "1505", "1507", "23058", "23059"])
			expect(
				available.some(b => b.version === "4.6" && b.up5.includes(id))
			).toBe(true);
		expect(
			available.some(b => b.version === "4.6" && b.up5.includes("23055"))
		).toBe(false);
	});

	test("public schedule reads dates without executing embedded scripts", () => {
		const sample = {
			...catalog,
			banners: [
				{ ...character, start: null, end: null, source: "community" }
			]
		};
		const html =
			'<section><div><h2>4.5 版本</h2></div><div><dl><dd>2026-09-12 12:00 CST</dd><dd>2026-09-28 03:59 CST</dd></dl><img src="https://cdn.jsdelivr.net/gh/Mar-7th/StarRailRes@master/icon/character/1513.png"></div></section>';
		const updated = applyPublicSchedule(sample, html);
		expect(updated.banners[0]!.start).toBe(
			Date.parse("2026-09-12T12:00:00+08:00")
		);
		expect(
			availableBanners(updated, Date.parse("2026-09-11"))
		).toHaveLength(1);
	});
	test("an unsupported event type cannot silently inherit ordinary warp rules", () => {
		const cache: OfficialCache = {
			tw: {
				fetchedAt: Date.now(),
				data: {
					cur_game_version: "99.0",
					avatar_card_pool_list: [
						{
							id: "x",
							version: "99.0",
							gacha_time_type: "GachaTimeTypeNewMechanic",
							time_info: { start_ts: "100", end_ts: "200" },
							avatar_list: [
								{
									item_id: "1513",
									item_name: "Test",
									rarity: "5"
								}
							],
							equip_list: []
						}
					],
					equip_card_pool_list: []
				}
			}
		};
		const next = applyOfficial(catalog, cache);
		expect(next.banners.some(b => b.version === "99.0")).toBe(false);
		expect(next.warnings.join()).toContain("GachaTimeTypeNewMechanic");
	});
	test("official metadata adds a new patch without waiting for the third-party catalog", () => {
		const base = structuredClone(catalog);
		base.banners = base.banners.filter(b => b.version !== "4.6");
		delete base.items["1503"];
		delete base.items["23055"];
		const before = structuredClone(base);
		const cache: OfficialCache = JSON.parse(
			readFileSync(
				"src/assets/data/simulator/official-pools.json",
				"utf8"
			)
		);
		const next = applyOfficial(base, cache);
		expect(base).toEqual(before);
		const pearl = next.banners.find(
			b => b.version === "4.6" && b.up5.includes("1503")
		)!;
		const cone = next.banners.find(
			b => b.version === "4.6" && b.up5.includes("23055")
		)!;
		expect(pearl).toMatchObject({
			kind: "character",
			group: "character",
			rules: "v1",
			inheritedFrom: "4.5",
			selectable: false
		});
		expect(next.items["1503"]).toMatchObject({
			kind: "character",
			path: "Elation",
			element: "Ice",
			rarity: 5
		});
		expect(next.items["23055"]).toMatchObject({
			kind: "lightcone",
			path: "Elation",
			rarity: 5
		});
		expect(
			cone.pool5.every(id => next.items[id]!.kind === "lightcone")
		).toBe(true);
		expect(pearl.pool5).not.toContain("1513");
		expect(pearl.pool4).toContain("21066");
		expect(pearl.pool4).not.toContain("1201");
		expect(next.banners.find(b => b.id === "4.5-standard")).toEqual(
			before.banners.find(b => b.id === "4.5-standard")
		);
		expect(() => validateCatalog(next)).not.toThrow();
		const pull = simulate(next, pearl, emptyUser(), "standard", 1, () => 0);
		expect(pull.pulls[0]!.item.id).toBe("1503");
		expect(next.items["1503"]!.artworkPending).toBe(true);
		delete next.items["1503"]!.artworkPending;
		expect(
			availableBanners(next, pearl.start! - 1).some(
				b => b.id === pearl.id
			)
		).toBe(true);
		expect(
			availableBanners(next, pearl.start!).some(b => b.id === pearl.id)
		).toBe(true);
		next.items["1503"]!.artworkPending = true;
		expect(
			availableBanners(next, pearl.start!).some(b => b.id === pearl.id)
		).toBe(false);
	});
});

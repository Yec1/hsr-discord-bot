import { mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync, statSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fixture from "./fixtures/scoring/fribbels.json";
import seed from "@/assets/data/scoringProfiles.json";
import { buildScoringSnapshot, validateScoringSnapshot, GAME_DATA_PATH, CHARACTER_PREFIX, type ScoringSnapshot } from "@/utilities/hsr/fribbelsScoring.js";
import { createFribbelsSource, ScoringProfileStore, SCORING_UPDATE_INTERVAL } from "@/utilities/hsr/scoringProfiles.js";
import { analyzeEffectiveStats } from "@/utilities/hsr/effectiveStats.js";

const pearlPath = `${CHARACTER_PREFIX}1500/Pearl.ts`;
const newer = "a".repeat(40);
const now = "2026-09-30T12:00:00.000Z";
function sources() { return new Map(Object.entries(fixture.sources)); }
function snapshot(revision = fixture.revision, input = sources()) { return buildScoringSnapshot(input, revision, now); }
function updatedSources() {
	const input = sources();
	input.set(pearlPath, input.get(pearlPath)!.replace("[Stats.RES]: 0.5", "[Stats.RES]: 0"));
	// A new character needs only an upstream catalog entry and profile; no local ID list.
	input.set(`${CHARACTER_PREFIX}1500/NewCharacter.ts`, input.get(pearlPath)!.replace("id: '1503'", "id: '1599'"));
	const game = JSON.parse(input.get(GAME_DATA_PATH)!);
	game.characters["1599"] = { id: "1599", name: "New character", unreleased: false };
	input.set(GAME_DATA_PATH, JSON.stringify(game));
	return input;
}

describe("Fribbels source conversion", () => {
	it("validates the bundled offline snapshot", () => { expect(() => validateScoringSnapshot(seed)).not.toThrow(); });
	it("converts real Pearl recommendations and accounts for legal main/sub combinations", () => {
		const p = snapshot().characters["1503"]!;
		expect(p.weight.DefenceDelta).toBe(0.4);
		expect(p.weight.DefenceAddedRatio).toBe(1);
		expect(p.weight.StatusResistanceBase).toBe(0.5);
		expect(p.main["3"]).toEqual({ DefenceAddedRatio: 1, HealRatioBase: 1 });
		// Head/hands/healing body/ERR rope: 9.48; speed boots/DEF sphere: 8.28.
		expect(p.max).toBeCloseTo((4 * 9.48 + 2 * 8.28) / 6, 6);
	});
	it("expands upstream unrestricted main stats and supports both Trailblazer IDs", () => {
		const { characters } = snapshot();
		expect(characters["8009"]!.main["3"]).toHaveProperty("HealRatioBase", 1);
		expect(Object.keys(characters["8009"]!.main["5"]!)).toHaveLength(10);
		expect(characters["8010"]!.contentHash).toBe(characters["8009"]!.contentHash);
	});
	it("uses the released rebuff for base IDs but does not select unreleased forms", () => {
		expect(snapshot().characters["1212"]!.weight.HPAddedRatio).toBe(1);
		expect(snapshot().characters["1212"]!.sourceCharacterId).toBe("1212b1");
		const input = sources();
		const game = JSON.parse(input.get(GAME_DATA_PATH)!);
		game.characters["1212b1"].unreleased = true;
		game.characters["1503"].unreleased = true;
		input.set(GAME_DATA_PATH, JSON.stringify(game));
		const s = snapshot(fixture.revision, input);
		expect(s.characters["1503"]).toBeUndefined();
		expect(s.characters["1212b1"]).toBeUndefined();
		expect(s.characters["1212"]!.weight.AttackAddedRatio).toBe(0.75);
	});
	it("rejects missing weights, missing characters and executable expressions", () => {
		for (const replacement of ["", "[Stats.RES]: process.exit(1),", "[Stats.RES]: 1.5,"]) {
			const input = sources();
			input.set(pearlPath, input.get(pearlPath)!.replace("[Stats.RES]: 0.5,", replacement));
			expect(() => snapshot(fixture.revision, input)).toThrow();
		}
		const input = sources(); input.delete(pearlPath);
		expect(() => snapshot(fixture.revision, input)).toThrow("Missing released character scoring: 1503");
	});
	it("pins every downloaded source to the resolved commit", async () => {
		const input = sources();
		const fetch = jest.fn(async (url: string) => {
			if (url.endsWith("/commits/main")) return JSON.stringify({ sha: fixture.revision });
			if (url.includes("/git/trees/")) return JSON.stringify({ truncated: false, tree: [...input.keys()].map(path => ({ path, type: "blob" })) });
			const path = url.split(`/${fixture.revision}/`)[1];
			if (!path || !input.has(path)) throw new Error(`Unexpected URL: ${url}`);
			return input.get(path)!;
		});
		const provider = createFribbelsSource(fetch);
		const result = await provider.load(await provider.revision());
		expect(result.characters["1503"]!.weight.DefenceDelta).toBe(0.4);
		expect(fetch.mock.calls.filter(([url]) => url.includes("raw.githubusercontent.com")).every(([url]) => url.includes(`/${fixture.revision}/`))).toBe(true);
	});
});

describe("automatic scoring refresh", () => {
	let dir: string;
	let cachePath: string;
	let logs: jest.Mock;
	beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "hsr-scoring-test-")); cachePath = join(dir, "scores.json"); logs = jest.fn(); });
	afterEach(() => { rmSync(dir, { recursive: true, force: true }); jest.useRealTimers(); });

	function storeWithSeed(load: () => Promise<ScoringSnapshot>, revision = newer) {
		writeFileSync(cachePath, JSON.stringify(snapshot()));
		const source = { revision: jest.fn(async () => revision), load: jest.fn(load) };
		return { source, store: new ScoringProfileStore({ cachePath, source, log: logs }) };
	}

	it("replaces existing weights, adds new characters and changes effective stats together", async () => {
		const { store } = storeWithSeed(async () => snapshot(newer, updatedSources()));
		const previous = store.getProfile("1503")!;
		expect(analyzeEffectiveStats("1503", [], undefined, previous).effectiveTypes.has("StatusResistanceBase")).toBe(true);
		await store.refresh();
		const current = store.getProfile("1503")!;
		expect(previous.weight.StatusResistanceBase).toBe(0.5); // In-flight render retains its version.
		expect(current.weight.StatusResistanceBase).toBe(0);
		expect(current.max).not.toBe(previous.max);
		expect(analyzeEffectiveStats("1503", [], undefined, current).effectiveTypes.has("StatusResistanceBase")).toBe(false);
		expect(store.getProfile("1599")).toBeDefined();
		expect(new ScoringProfileStore({ cachePath, log: logs }).getProfile("1599")).toEqual(store.getProfile("1599"));
		expect(readdirSync(dir)).toEqual(["scores.json"]);
		expect(Object.isFrozen(current.weight)).toBe(true);
	});

	it("coalesces refreshes and serves the current snapshot while the download is pending", async () => {
		let finish!: (s: ScoringSnapshot) => void;
		const { store, source } = storeWithSeed(() => new Promise(resolve => { finish = resolve; }));
		const a = store.refresh(); const b = store.refresh(true);
		expect(a).toBe(b);
		await Promise.resolve();
		expect((await store.getProfileReady("1503"))!.weight.StatusResistanceBase).toBe(0.5);
		finish(snapshot(newer, updatedSources()));
		await a;
		expect(source.load).toHaveBeenCalledTimes(1);
	});

	it.each(["network", "format", "missing", "write"])("retains the last snapshot on %s failure", async failure => {
		const { store } = storeWithSeed(async () => {
			if (failure === "network") throw new Error("offline");
			const s = snapshot(newer, updatedSources());
			if (failure === "format") s.characters["1503"]!.weight.SpeedDelta = NaN;
			if (failure === "missing") return snapshot(newer); // valid but remove an existing ID below
			return s;
		});
		if (failure === "missing") {
			writeFileSync(cachePath, JSON.stringify(snapshot(fixture.revision, updatedSources())));
			const missing = new ScoringProfileStore({ cachePath, log: logs, source: { revision: async () => newer, load: async () => snapshot(newer) } });
			await missing.refresh();
			expect(missing.lastError).toMatch(/removed/);
			expect(missing.getProfile("1599")).toBeDefined();
			return;
		}
		const before = store.getSnapshot();
		if (failure === "write") { rmSync(cachePath); mkdirSync(cachePath); }
		await store.refresh();
		expect(store.lastError).toBeTruthy();
		expect(store.getSnapshot()).toBe(before);
		if (failure !== "write") expect(JSON.parse(readFileSync(cachePath, "utf8"))).toEqual(before);
		expect(readdirSync(dir).some(p => p.endsWith(".tmp"))).toBe(false);
	});

	it("does not download unchanged commits or rewrite unchanged profile data", async () => {
		const { store, source } = storeWithSeed(async () => snapshot(newer));
		const before = statSync(cachePath).mtimeMs;
		await store.refresh(true); await store.refresh(true);
		expect(source.load).toHaveBeenCalledTimes(1);
		expect(statSync(cachePath).mtimeMs).toBe(before);
		expect(store.lastError).toBeNull();
	});

	it("checks at startup and every six hours, and stops its timers", async () => {
		jest.useFakeTimers();
		const { store, source } = storeWithSeed(async () => snapshot(), fixture.revision);
		store.start(); store.start();
		await jest.advanceTimersByTimeAsync(5000);
		expect(source.revision).toHaveBeenCalledTimes(1);
		await jest.advanceTimersByTimeAsync(SCORING_UPDATE_INTERVAL - 5000);
		expect(source.revision).toHaveBeenCalledTimes(2);
		expect(source.load).not.toHaveBeenCalled();
		store.stop(); await jest.advanceTimersByTimeAsync(SCORING_UPDATE_INTERVAL);
		expect(source.revision).toHaveBeenCalledTimes(2);
	});

	it("uses the seed after cache corruption; a wholly empty offline install leaves scoring unavailable", async () => {
		const seedPath = join(dir, "seed.json"); writeFileSync(seedPath, JSON.stringify(snapshot()));
		writeFileSync(cachePath, "broken json");
		expect(new ScoringProfileStore({ cachePath, seedPath, log: logs }).getProfile("1503")).toBeDefined();
		const revision = jest.fn(async () => { throw new Error("offline"); });
		const store = new ScoringProfileStore({ cachePath, log: logs, source: { revision, load: jest.fn() } });
		expect(await store.getProfileReady("1503")).toBeUndefined();
		expect(await store.getProfileReady("1503")).toBeUndefined();
		expect(revision).toHaveBeenCalledTimes(1);
		expect(readFileSync(cachePath, "utf8")).toBe("broken json");
	});
});

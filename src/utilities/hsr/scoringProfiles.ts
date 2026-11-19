import axios from "axios";
import { readFileSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import {
	buildScoringSnapshot, validateScoringSnapshot, FRIBBELS_REPOSITORY,
	GAME_DATA_PATH, CONSTANTS_PATH, SCALING_PATH, CHARACTER_PREFIX,
	type ScoringSnapshot, type ScoringProfile
} from "./fribbelsScoring.js";

export type { ScoringWeights, ScoringSnapshot, ScoringProfile } from "./fribbelsScoring.js";
export const SCORING_UPDATE_INTERVAL = 6 * 60 * 60 * 1000;
const RETRY_DELAY = 60 * 1000;
const API = `https://api.github.com/repos/${FRIBBELS_REPOSITORY}`;
const RAW = `https://raw.githubusercontent.com/${FRIBBELS_REPOSITORY}`;
type FetchText = (url: string) => Promise<string>;

const fetchText: FetchText = async url => {
	const response = await axios.get<string>(url, {
		timeout: 15000, responseType: "text", transformResponse: [data => data],
		maxContentLength: 10 * 1024 * 1024,
		headers: { "User-Agent": "hsr-discord-bot/scoring-sync", Accept: "application/vnd.github+json" }
	});
	if (typeof response.data !== "string") throw new Error("Unexpected scoring source response");
	return response.data;
};

export interface ScoringSource {
	revision(): Promise<string>;
	load(revision: string): Promise<ScoringSnapshot>;
}

export function createFribbelsSource(fetch: FetchText = fetchText): ScoringSource {
	return {
		async revision() {
			const value = JSON.parse(await fetch(`${API}/commits/main`));
			if (!/^[a-f0-9]{40}$/.test(value.sha)) throw new Error("Invalid Fribbels commit");
			return value.sha;
		},
		async load(revision) {
			if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error("Invalid Fribbels commit");
			const tree = JSON.parse(await fetch(`${API}/git/trees/${revision}?recursive=1`));
			if (tree.truncated !== false || !Array.isArray(tree.tree)) throw new Error("Incomplete Fribbels tree");
			const paths: string[] = tree.tree.filter((f: any) => f.type === "blob" && typeof f.path === "string" &&
				f.path.startsWith(CHARACTER_PREFIX) && f.path.endsWith(".ts") && !f.path.endsWith(".test.ts"))
				.map((f: any) => f.path);
			if (!paths.length || paths.length > 1000 || paths.some(p => p.includes("..") || !/^[a-zA-Z0-9_./-]+$/.test(p))) throw new Error("Invalid character source paths");
			paths.push(GAME_DATA_PATH, CONSTANTS_PATH, SCALING_PATH);
			const sources = new Map<string, string>();
			let cursor = 0;
			// Bound downloads; existing profiles remain available throughout the update.
			const workers = await Promise.allSettled(Array.from({ length: 6 }, async () => {
				while (cursor < paths.length) {
					const path = paths[cursor++]!;
					sources.set(path, await fetch(`${RAW}/${revision}/${path}`));
				}
			}));
			const failed = workers.find(r => r.status === "rejected");
			if (failed?.status === "rejected") throw failed.reason;
			return buildScoringSnapshot(sources, revision, new Date().toISOString());
		}
	};
}

function freeze<T>(value: T): T {
	if (value && typeof value === "object" && !Object.isFrozen(value)) {
		for (const child of Object.values(value)) freeze(child);
		Object.freeze(value);
	}
	return value;
}
function readSnapshot(path: string, log: (message: string) => void): ScoringSnapshot | null {
	try {
		const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
		validateScoringSnapshot(parsed);
		return freeze(parsed);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") log(`[Scoring] Ignoring invalid cache ${path}: ${String(error)}`);
		return null;
	}
}
export interface ScoringStoreOptions {
	cachePath: string;
	seedPath?: string;
	source?: ScoringSource;
	now?: () => number;
	log?: (message: string) => void;
}

export class ScoringProfileStore {
	private snapshot: ScoringSnapshot | null;
	private readonly source: ScoringSource;
	private readonly now: () => number;
	private readonly log: (message: string) => void;
	private inFlight: Promise<ScoringSnapshot | null> | undefined;
	private lastAttempt = -Infinity;
	private checkedRevision: string | undefined;
	private interval: ReturnType<typeof setInterval> | undefined;
	private startup: ReturnType<typeof setTimeout> | undefined;
	lastCheckedAt = 0;
	lastError: string | null = null;

	constructor(private readonly options: ScoringStoreOptions) {
		this.source = options.source ?? createFribbelsSource();
		this.now = options.now ?? Date.now;
		this.log = options.log ?? console.info;
		const cache = readSnapshot(options.cachePath, this.log);
		const seed = options.seedPath ? readSnapshot(options.seedPath, this.log) : null;
		this.snapshot = cache && (!seed || Date.parse(cache.updatedAt) >= Date.parse(seed.updatedAt)) ? cache : seed;
	}

	getSnapshot(): ScoringSnapshot | null { return this.snapshot; }
	getProfile(id: string | number): ScoringProfile | undefined { return this.snapshot?.characters[String(id)]; }

	async getProfileReady(id: string | number): Promise<ScoringProfile | undefined> {
		// Serve cached profiles without waiting for network. Empty installations bootstrap once.
		if (!this.snapshot) await this.refresh();
		return this.getProfile(id);
	}

	start(): void {
		if (this.interval) return;
		this.startup = setTimeout(() => { void this.refresh(true); }, 5000);
		this.interval = setInterval(() => { void this.refresh(true); }, SCORING_UPDATE_INTERVAL);
		this.startup.unref?.();
		this.interval.unref?.();
	}
	stop(): void {
		if (this.startup) clearTimeout(this.startup);
		if (this.interval) clearInterval(this.interval);
		this.startup = undefined;
		this.interval = undefined;
	}

	refresh(force = false): Promise<ScoringSnapshot | null> {
		if (this.inFlight) return this.inFlight;
		if (!force && this.now() - this.lastAttempt < (this.lastError ? RETRY_DELAY : SCORING_UPDATE_INTERVAL)) return Promise.resolve(this.snapshot);
		this.lastAttempt = this.now();
		this.inFlight = this.update().finally(() => { this.inFlight = undefined; });
		return this.inFlight;
	}

	private async update(): Promise<ScoringSnapshot | null> {
		try {
			const revision = await this.source.revision();
			if (revision !== (this.checkedRevision ?? this.snapshot?.revision)) {
				const candidate = await this.source.load(revision);
				validateScoringSnapshot(candidate);
				if (candidate.revision !== revision) throw new Error("Scoring source revision mismatch");
				if (this.snapshot && Object.keys(this.snapshot.characters).some(id => !candidate.characters[id])) throw new Error("Scoring update unexpectedly removed existing characters");
				if (candidate.contentHash !== this.snapshot?.contentHash) {
					const count = Object.keys(candidate.characters).filter(id => candidate.characters[id]!.contentHash !== this.snapshot?.characters[id]?.contentHash).length;
					await this.persist(candidate);
					this.snapshot = freeze(candidate);
					this.log(`[Scoring] Updated ${count} profiles; ${Object.keys(candidate.characters).length} available; commit ${revision}`);
				}
			}
			this.checkedRevision = revision;
			this.lastCheckedAt = this.now();
			this.lastError = null;
		} catch (error) {
			this.lastError = error instanceof Error ? error.message : String(error);
			this.log(`[Scoring] Update failed; retaining last valid snapshot: ${this.lastError}`);
		}
		return this.snapshot;
	}

	private async persist(snapshot: ScoringSnapshot): Promise<void> {
		await mkdir(dirname(this.options.cachePath), { recursive: true });
		const temp = `${this.options.cachePath}.${process.pid}.${randomUUID()}.tmp`;
		try {
			await writeFile(temp, JSON.stringify(snapshot, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
			await rename(temp, this.options.cachePath);
		} finally { await rm(temp, { force: true }); }
	}
}

export const scoringProfileStore = new ScoringProfileStore({
	cachePath: "./data/relic-scoring.json",
	seedPath: "./src/assets/data/scoringProfiles.json"
});
export const getCachedScoringProfile = (id: string | number) => scoringProfileStore.getProfile(id);
export const getScoringProfile = (id: string | number) => scoringProfileStore.getProfileReady(id);

import Database from "better-sqlite3";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import {
	emptyUser,
	simulate,
	defaultRules,
	emptyPool,
	validateRules
} from "./engine.js";
import { isBannerAvailable, validateCatalog } from "./catalog.js";
import type { OfficialCache } from "./catalog.js";
import type {
	PoolKind,
	SimBanner,
	SimCatalog,
	SimMode,
	SimResult,
	SimRules,
	SimUser
} from "./types.js";

export class SimulatorStore {
	readonly db: Database.Database;
	constructor(
		path = join(process.cwd(), "data/simulator.sqlite"),
		private legacyPath = join(process.cwd(), "json.sqlite")
	) {
		if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
		this.db = new Database(path);
		this.db.pragma("busy_timeout = 5000");
		this.db.pragma("journal_mode = WAL");
		this.db
			.exec(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, data TEXT NOT NULL, legacy TEXT, created_at INTEGER NOT NULL);
			CREATE TABLE IF NOT EXISTS results (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, data TEXT NOT NULL);
			CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
			CREATE TABLE IF NOT EXISTS locks (key TEXT PRIMARY KEY, token TEXT NOT NULL, expires INTEGER NOT NULL);`);
	}
	close(): void {
		this.db.close();
	}
	private legacy(userId: string): unknown {
		if (!existsSync(this.legacyPath)) return null;
		const old = new Database(this.legacyPath, { readonly: true });
		try {
			const row = old
				.prepare("SELECT json FROM json WHERE ID = ?")
				.get(userId) as { json: string } | undefined;
			return row ? (JSON.parse(row.json)?.sim ?? null) : null;
		} finally {
			old.close();
		}
	}
	private getOrCreate(userId: string): SimUser {
		const row = this.db
			.prepare("SELECT data FROM users WHERE id = ?")
			.get(userId) as { data: string } | undefined;
		if (row) return JSON.parse(row.data);
		const data = emptyUser();
		this.db
			.prepare("INSERT INTO users VALUES (?, ?, ?, ?)")
			.run(
				userId,
				JSON.stringify(data),
				JSON.stringify(this.legacy(userId)),
				Date.now()
			);
		return data;
	}
	hasUser(userId: string): boolean {
		return Boolean(
			this.db.prepare("SELECT 1 FROM users WHERE id = ?").get(userId)
		);
	}
	getUser(userId: string): SimUser {
		return this.db.transaction(() => this.getOrCreate(userId)).immediate();
	}
	private saveUser(userId: string, data: SimUser): void {
		this.db
			.prepare("UPDATE users SET data = ? WHERE id = ?")
			.run(JSON.stringify(data), userId);
	}
	getResult(requestId: string, userId: string): SimResult | null {
		const row = this.db
			.prepare("SELECT data FROM results WHERE id = ? AND user_id = ?")
			.get(requestId, userId) as { data: string } | undefined;
		return row ? JSON.parse(row.data) : null;
	}
	pull(
		userId: string,
		requestId: string,
		catalog: SimCatalog,
		banner: SimBanner,
		mode: SimMode,
		count: 1 | 10,
		target?: string,
		random?: () => number
	): SimResult {
		return this.db
			.transaction(() => {
				const previous = this.getResult(requestId, userId);
				if (previous) return previous;
				if (!isBannerAvailable(catalog, banner))
					throw new Error(
						"Banner artwork or paired character is not ready"
					);
				const outcome = simulate(
					catalog,
					banner,
					this.getOrCreate(userId),
					mode,
					count,
					random,
					target
				);
				const result: SimResult = {
					requestId,
					banner,
					mode,
					pulls: outcome.pulls,
					state: outcome.state,
					createdAt: Date.now(),
					catalogUpdatedAt: catalog.updatedAt,
					hardPity:
						mode === "custom"
							? (
									outcome.user.custom.settings[banner.kind] ??
									defaultRules(banner.kind)
								).hard5
							: defaultRules(banner.kind).hard5,
					...(target ? { target } : {})
				};
				this.saveUser(userId, outcome.user);
				this.db
					.prepare("INSERT INTO results VALUES (?, ?, ?)")
					.run(requestId, userId, JSON.stringify(result));
				return result;
			})
			.immediate();
	}
	continuePull(
		userId: string,
		parentId: string,
		requestId: string,
		catalog: SimCatalog,
		count: 1 | 10
	): SimResult | null {
		return this.db
			.transaction(() => {
				const parent = this.getResult(parentId, userId);
				if (!parent) throw new Error("Missing result");
				if (parent.continuationId) return null;
				const banner = catalog.banners.find(
					b => b.id === parent.banner.id
				);
				if (!banner) throw new Error("Missing banner");
				const result = this.pull(
					userId,
					requestId,
					catalog,
					banner,
					parent.mode,
					count,
					parent.target
				);
				// Consume both repeat choices in the same transaction as the draw.
				parent.continuationId = result.requestId;
				this.db
					.prepare(
						"UPDATE results SET data = ? WHERE id = ? AND user_id = ?"
					)
					.run(JSON.stringify(parent), parentId, userId);
				return result;
			})
			.immediate();
	}
	settings(
		userId: string,
		kind: PoolKind,
		values: SimRules,
		pity: number,
		guarantee: boolean
	): void {
		validateRules(values);
		if (!Number.isInteger(pity) || pity < 0 || pity >= values.hard5)
			throw new Error("Invalid current pity");
		this.db
			.transaction(() => {
				const user = this.getOrCreate(userId);
				user.custom.settings[kind] = values;
				const state = (user.custom.pools[kind] ??= emptyPool());
				state.pity5 = pity;
				state.guarantee5 = guarantee;
				this.saveUser(userId, user);
			})
			.immediate();
	}
	setNonUp(
		userId: string,
		mode: SimMode,
		ids: string[],
		allowed: string[]
	): void {
		if (
			ids.length !== 7 ||
			new Set(ids).size !== 7 ||
			ids.some(id => !allowed.includes(id))
		)
			throw new Error("Choose seven distinct eligible characters");
		this.db
			.transaction(() => {
				const user = this.getOrCreate(userId);
				user[mode].nonUp = ids;
				this.saveUser(userId, user);
			})
			.immediate();
	}
	claimStandard(
		userId: string,
		mode: SimMode,
		itemId: string,
		allowed: string[]
	): number {
		return this.db
			.transaction(() => {
				const user = this.getOrCreate(userId),
					data = user[mode];
				if (
					!allowed.includes(itemId) ||
					(data.pools.standard?.total ?? 0) < 300 ||
					data.standardRewardClaimed
				)
					throw new Error(
						"Standard reward requires 300 pulls and can be claimed once"
					);
				data.standardRewardClaimed = true;
				data.inventory[itemId] = (data.inventory[itemId] ?? 0) + 1;
				this.saveUser(userId, user);
				return data.inventory[itemId]!;
			})
			.immediate();
	}
	getMeta<T>(key: string): T | null {
		const row = this.db
			.prepare("SELECT value FROM meta WHERE key = ?")
			.get(key) as { value: string } | undefined;
		return row ? JSON.parse(row.value) : null;
	}
	setMeta(key: string, value: unknown): void {
		this.db
			.prepare(
				"INSERT INTO meta VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
			)
			.run(key, JSON.stringify(value));
	}
	publish(catalog: SimCatalog): void {
		validateCatalog(catalog);
		this.setMeta("catalog", catalog);
	}
	lock(key: string, token: string, ttl: number): boolean {
		return this.db
			.transaction(() => {
				this.db
					.prepare("DELETE FROM locks WHERE key = ? AND expires <= ?")
					.run(key, Date.now());
				return (
					this.db
						.prepare("INSERT OR IGNORE INTO locks VALUES (?, ?, ?)")
						.run(key, token, Date.now() + ttl).changes === 1
				);
			})
			.immediate();
	}
	unlock(key: string, token: string): void {
		this.db
			.prepare("DELETE FROM locks WHERE key = ? AND token = ?")
			.run(key, token);
	}
}
let singleton: SimulatorStore | null = null;
export const simulatorStore = (): SimulatorStore =>
	(singleton ??= new SimulatorStore());
export function readOfficialCache(
	path = join(process.cwd(), "json.sqlite")
): OfficialCache {
	if (!existsSync(path)) return {};
	const db = new Database(path, { readonly: true });
	try {
		const row = db
			.prepare("SELECT json FROM json WHERE ID = ?")
			.get("hsrCardPoolCache") as { json: string } | undefined;
		return row ? JSON.parse(row.json) : {};
	} finally {
		db.close();
	}
}

import { getHsrRegion } from "@yeci226/hoyoapi";

import { database } from "@/index.js";
import { autoRefreshCookie } from "@/utilities/index.js";
import {
	getBoundUserIds,
	getLegacyAccountAtIndex,
	getLegacyAccounts,
	updateAccountCookieAtIndex,
	type LegacyAccountEntry
} from "@/utilities/accountStore.js";
import Logger from "@/utilities/core/logger.js";
import { OFFICIAL_WARP_POOL_LABELS } from "@/assets/languages/officialWarp.js";

export const OFFICIAL_WARP_TYPES = {
	character: "GachaType_AvatarUp",
	lightCone: "GachaType_EquipmentUp",
	collabCharacter: "GachaType_CollabAvatarUp",
	collabLightCone: "GachaType_CollabEquipmentUp",
	standard: "GachaType_Standard",
	newbie: "GachaType_Newbie"
} as const;

export type OfficialWarpPool = keyof typeof OFFICIAL_WARP_TYPES;
export type OfficialWarpSource = "command" | "background";

export const OFFICIAL_WARP_POOL_ORDER = Object.keys(
	OFFICIAL_WARP_TYPES
) as OfficialWarpPool[];

export const OFFICIAL_WARP_LABELS: Record<
	"tw" | "cn" | "en",
	Record<OfficialWarpPool, string>
> = OFFICIAL_WARP_POOL_LABELS;

export interface OfficialWarpItem {
	itemId: string;
	name: string;
	icon: string;
	bigIcon?: string;
	rarity: number;
}

export interface OfficialWarpRecord {
	sourceId: string;
	item: OfficialWarpItem;
	gachaCount: number;
	isUp: boolean;
	firstSeenAt: string;
	lastSeenAt: string;
}

export interface OfficialWarpPoolCard {
	gachaId: string;
	pool: "character" | "lightCone";
	version: string;
	poolName: string;
	totalCount: number;
	upCount: number;
	upItem?: OfficialWarpItem;
	firstSeenAt: string;
	lastSeenAt: string;
}

export interface OfficialWarpPoolState {
	versionId: string;
	currentPity: number;
	records: OfficialWarpRecord[];
	lastSyncedAt: string;
}

export interface OfficialWarpStore {
	schemaVersion: 1;
	archiveStartedAt: string;
	lastFullSyncAt: string;
	lastCommandSyncAt?: string;
	lastBackgroundSyncAt?: string;
	poolCards: OfficialWarpPoolCard[];
	pools: Record<OfficialWarpPool, OfficialWarpPoolState>;
}

interface PoolSnapshot {
	versionId: string;
	currentPity: number;
	records: Array<Omit<OfficialWarpRecord, "firstSeenAt" | "lastSeenAt">>;
}

export interface OfficialWarpSnapshot {
	observedAt: string;
	poolCards: Array<Omit<OfficialWarpPoolCard, "firstSeenAt" | "lastSeenAt">>;
	pools: Record<OfficialWarpPool, PoolSnapshot>;
}

class OfficialWarpError extends Error {
	constructor(
		message: string,
		readonly auth = false
	) {
		super(message);
	}
}

const API_BASE = "https://sg-act-public-api.hoyolab.com/event/rpg_gacha_record";
const LOGIN_URL =
	"https://sg-act-public-api.hoyolab.com/common/badge/v1/login/account";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const inflight = new Map<string, Promise<OfficialWarpStore>>();
const writeLocks = new Map<string, Promise<void>>();
let backgroundStarted = false;

const storageKey = (userId: string, uid: string) =>
	`officialWarp:${userId}:${uid}`;

const emptyPools = (observedAt: string) =>
	Object.fromEntries(
		OFFICIAL_WARP_POOL_ORDER.map(pool => [
			pool,
			{
				versionId: "0",
				currentPity: 0,
				records: [],
				lastSyncedAt: observedAt
			}
		])
	) as unknown as Record<OfficialWarpPool, OfficialWarpPoolState>;

function parseCookieValue(cookie: string, name: string): string {
	const match = cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`, "i"));
	return match?.[1] ?? "";
}

export function mergeCookieValues(cookie: string, values: string[]): string {
	const pairs = new Map<string, string>();
	for (const pair of [
		...cookie.split(";"),
		...values.map(value => value.split(";", 1)[0]!)
	]) {
		const [name, ...parts] = pair.trim().split("=");
		if (name) pairs.set(name, parts.join("="));
	}
	return [...pairs].map(([name, value]) => `${name}=${value}`).join("; ");
}

export function clearOfficialSessionCookies(cookie: string): string {
	return cookie
		.split(";")
		.map(pair => pair.trim())
		.filter(pair => {
			const name = pair.split("=", 1)[0] ?? "";
			return !/^(?:e_|SERVER|_M?HYVUUID$)/i.test(name);
		})
		.join("; ");
}

function numberValue(value: unknown, fallback = 0): number {
	const parsed = Number(value);
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function itemValue(value: unknown): OfficialWarpItem {
	const item = value && typeof value === "object" ? (value as any) : {};
	return {
		itemId: String(item.item_id ?? item.id ?? ""),
		name: String(item.name ?? ""),
		icon: String(item.icon ?? ""),
		...(item.big_icon ? { bigIcon: String(item.big_icon) } : {}),
		rarity: numberValue(item.rarity, 5)
	};
}

function requestContext(account: LegacyAccountEntry) {
	if (!/^\d{9,10}$/.test(account.uid)) {
		throw new OfficialWarpError("無效的 HSR UID");
	}
	const region = String(getHsrRegion(Number(account.uid)));
	const deviceId =
		parseCookieValue(account.cookie, "_HYVUUID") ||
		parseCookieValue(account.cookie, "_MHYUUID");
	return { account, region, deviceId };
}

async function requestData<T>(
	context: ReturnType<typeof requestContext>,
	path: string,
	params: Record<string, string> = {}
): Promise<T> {
	const url = new URL(`${API_BASE}${path}`);
	for (const [key, value] of Object.entries({
		game_biz: "hkrpg_global",
		badge_region: context.region,
		badge_uid: context.account.uid,
		region: context.region,
		uid: context.account.uid,
		...params
	})) {
		if (value) url.searchParams.set(key, value);
	}

	const response = await fetch(url, {
		headers: {
			accept: "application/json, text/plain, */*",
			cookie: context.account.cookie,
			origin: "https://act.hoyolab.com",
			referer: "https://act.hoyolab.com/",
			"user-agent":
				"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
			"x-rpc-device_id": context.deviceId,
			"x-rpc-jump_source": "2",
			"x-rpc-lang": "zh-tw",
			"x-rpc-platform": "pc"
		},
		signal: AbortSignal.timeout(30_000)
	});
	if (!response.ok) {
		throw new OfficialWarpError(
			`HoYoLAB HTTP ${response.status}`,
			response.status === 401 || response.status === 403
		);
	}

	const body = (await response.json()) as any;
	const retcode = Number(body?.retcode ?? 0);
	if (retcode !== 0) {
		throw new OfficialWarpError(
			`HoYoLAB retcode ${retcode}`,
			[-100, -101, 10001].includes(retcode)
		);
	}
	if (!body || typeof body.data !== "object" || body.data === null) {
		throw new OfficialWarpError("HoYoLAB 回應缺少 data");
	}
	return body.data as T;
}

async function createOfficialSession(
	account: LegacyAccountEntry
): Promise<LegacyAccountEntry> {
	const cookie = clearOfficialSessionCookies(account.cookie);
	const context = requestContext({ ...account, cookie });
	const response = await fetch(LOGIN_URL, {
		method: "POST",
		headers: {
			accept: "application/json, text/plain, */*",
			"content-type": "application/json",
			cookie,
			origin: "https://act.hoyolab.com",
			referer: "https://act.hoyolab.com/",
			"user-agent":
				"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
			"x-rpc-device_id": context.deviceId,
			"x-rpc-lang": "zh-tw",
			"x-rpc-platform": "pc"
		},
		body: JSON.stringify({
			game_biz: "hkrpg_global",
			lang: "zh-tw",
			region: context.region,
			uid: account.uid
		}),
		signal: AbortSignal.timeout(30_000)
	});
	if (!response.ok) {
		throw new OfficialWarpError(
			`HoYoLAB 登入 HTTP ${response.status}`,
			response.status === 401 || response.status === 403
		);
	}
	const body = (await response.json()) as any;
	const retcode = Number(body?.retcode ?? 0);
	if (retcode !== 0) {
		throw new OfficialWarpError(
			`HoYoLAB 登入 retcode ${retcode}`,
			[-100, -101, 10001].includes(retcode)
		);
	}
	const setCookies =
		(
			response.headers as Headers & { getSetCookie?: () => string[] }
		).getSetCookie?.() ?? [];
	const sessionCookie = mergeCookieValues(cookie, setCookies);
	if (!parseCookieValue(sessionCookie, "e_hkrpg_token")) {
		throw new OfficialWarpError("HoYoLAB 登入未回傳抽卡活動憑證", true);
	}
	return { ...account, cookie: sessionCookie };
}

async function refreshOfficialSession(
	userId: string,
	index: number,
	account: LegacyAccountEntry
): Promise<LegacyAccountEntry> {
	const session = await createOfficialSession(account);
	if (session.cookie === account.cookie) return session;
	return (
		(await updateAccountCookieAtIndex(
			database,
			userId,
			index,
			session.cookie
		)) ?? session
	);
}

async function fetchPoolRecords(
	context: ReturnType<typeof requestContext>,
	pool: OfficialWarpPool
): Promise<PoolSnapshot> {
	let versionId = "";
	let maxId = "";
	let currentPity = 0;
	const records: PoolSnapshot["records"] = [];
	const cursors = new Set<string>();

	for (let page = 0; page < 100; page++) {
		const data = await requestData<any>(context, "/five_star_list", {
			gacha_type: OFFICIAL_WARP_TYPES[pool],
			...(versionId ? { version_id: versionId } : {}),
			...(maxId ? { max_id: maxId } : {})
		});
		if (!Array.isArray(data.list)) {
			throw new OfficialWarpError("HoYoLAB 五星紀錄格式錯誤");
		}

		for (const raw of data.list) {
			const gotItem = raw?.got_item === true;
			if (!gotItem) {
				currentPity = numberValue(raw?.gacha_count);
				continue;
			}
			const sourceId = String(raw?.uuid ?? raw?.id ?? "");
			if (!sourceId) {
				throw new OfficialWarpError("HoYoLAB 五星紀錄缺少穩定 ID");
			}
			records.push({
				sourceId,
				item: itemValue(raw?.item),
				gachaCount: numberValue(raw?.gacha_count),
				isUp: raw?.is_up === true
			});
		}

		versionId = String(data.version_id ?? versionId ?? "0");
		if (data.has_more !== true) {
			return { versionId: versionId || "0", currentPity, records };
		}
		const next = String(data.next_max_id ?? "");
		if (!next || next === "0" || cursors.has(next)) {
			throw new OfficialWarpError("HoYoLAB 五星紀錄游標無效");
		}
		cursors.add(next);
		maxId = next;
	}

	throw new OfficialWarpError("HoYoLAB 五星紀錄頁數異常");
}

async function fetchPoolCards(
	context: ReturnType<typeof requestContext>,
	pool: "character" | "lightCone"
): Promise<OfficialWarpSnapshot["poolCards"]> {
	const data = await requestData<any>(context, "/pool_stat", {
		gacha_type: OFFICIAL_WARP_TYPES[pool]
	});
	if (!Array.isArray(data.cards)) {
		throw new OfficialWarpError("HoYoLAB 卡池統計格式錯誤");
	}
	return data.cards.map((raw: any) => {
		const gachaId = String(raw?.gacha_id ?? "");
		if (!gachaId) throw new OfficialWarpError("HoYoLAB 卡池缺少 ID");
		return {
			gachaId,
			pool,
			version: String(raw?.version ?? ""),
			poolName: String(raw?.pool_name ?? ""),
			totalCount: numberValue(raw?.total_count),
			upCount: numberValue(raw?.up_count),
			...(raw?.up_item ? { upItem: itemValue(raw.up_item) } : {})
		};
	});
}

async function fetchSnapshot(
	account: LegacyAccountEntry
): Promise<OfficialWarpSnapshot> {
	const context = requestContext(account);
	const observedAt = new Date().toISOString();
	const [characterCards, lightConeCards, ...poolResults] = await Promise.all([
		fetchPoolCards(context, "character"),
		fetchPoolCards(context, "lightCone"),
		...OFFICIAL_WARP_POOL_ORDER.map(pool => fetchPoolRecords(context, pool))
	]);
	return {
		observedAt,
		poolCards: [...characterCards, ...lightConeCards],
		pools: Object.fromEntries(
			OFFICIAL_WARP_POOL_ORDER.map((pool, index) => [
				pool,
				poolResults[index]!
			])
		) as Record<OfficialWarpPool, PoolSnapshot>
	};
}

function newerOrEqual(incoming: string, existing: string | undefined): boolean {
	return !existing || Date.parse(incoming) >= Date.parse(existing);
}

export function mergeOfficialWarpStore(
	existing: OfficialWarpStore | null,
	snapshot: OfficialWarpSnapshot,
	source: OfficialWarpSource
): OfficialWarpStore {
	const store: OfficialWarpStore = existing
		? structuredClone(existing)
		: {
				schemaVersion: 1,
				archiveStartedAt: snapshot.observedAt,
				lastFullSyncAt: snapshot.observedAt,
				poolCards: [],
				pools: emptyPools(snapshot.observedAt)
			};

	for (const pool of OFFICIAL_WARP_POOL_ORDER) {
		const incoming = snapshot.pools[pool];
		const current = store.pools[pool];
		if (!newerOrEqual(snapshot.observedAt, current.lastSyncedAt)) continue;
		const oldById = new Map(
			current.records.map(record => [record.sourceId, record])
		);
		const incomingIds = new Set(
			incoming.records.map(record => record.sourceId)
		);
		current.records = [
			...incoming.records.map(record => {
				const old = oldById.get(record.sourceId);
				return {
					...record,
					firstSeenAt: old?.firstSeenAt ?? snapshot.observedAt,
					lastSeenAt: snapshot.observedAt
				};
			}),
			...current.records.filter(
				record => !incomingIds.has(record.sourceId)
			)
		];
		current.versionId = incoming.versionId;
		current.currentPity = incoming.currentPity;
		current.lastSyncedAt = snapshot.observedAt;
	}

	const oldCards = new Map(store.poolCards.map(card => [card.gachaId, card]));
	const incomingIds = new Set(snapshot.poolCards.map(card => card.gachaId));
	store.poolCards = [
		...snapshot.poolCards.map(card => {
			const old = oldCards.get(card.gachaId);
			if (old && !newerOrEqual(snapshot.observedAt, old.lastSeenAt))
				return old;
			return {
				...card,
				firstSeenAt: old?.firstSeenAt ?? snapshot.observedAt,
				lastSeenAt: snapshot.observedAt
			};
		}),
		...store.poolCards.filter(card => !incomingIds.has(card.gachaId))
	];
	store.lastFullSyncAt = newerOrEqual(
		snapshot.observedAt,
		store.lastFullSyncAt
	)
		? snapshot.observedAt
		: store.lastFullSyncAt;
	if (source === "command") {
		if (newerOrEqual(snapshot.observedAt, store.lastCommandSyncAt)) {
			store.lastCommandSyncAt = snapshot.observedAt;
		}
	} else if (newerOrEqual(snapshot.observedAt, store.lastBackgroundSyncAt)) {
		store.lastBackgroundSyncAt = snapshot.observedAt;
	}
	return store;
}

async function withWriteLock<T>(
	key: string,
	task: () => Promise<T>
): Promise<T> {
	const previous = writeLocks.get(key) ?? Promise.resolve();
	let release!: () => void;
	const current = new Promise<void>(resolve => {
		release = resolve;
	});
	const queued = previous.then(() => current);
	writeLocks.set(key, queued);
	await previous;
	try {
		return await task();
	} finally {
		release();
		if (writeLocks.get(key) === queued) writeLocks.delete(key);
	}
}

async function persistSnapshot(
	userId: string,
	uid: string,
	snapshot: OfficialWarpSnapshot,
	source: OfficialWarpSource
): Promise<OfficialWarpStore> {
	const key = storageKey(userId, uid);
	return withWriteLock(key, async () => {
		const existing = await database.get<OfficialWarpStore>(key);
		const merged = mergeOfficialWarpStore(existing, snapshot, source);
		await database.set(key, merged);
		return merged;
	});
}

export function getOfficialWarpStore(
	userId: string,
	uid: string
): Promise<OfficialWarpStore | null> {
	return database.get<OfficialWarpStore>(storageKey(userId, uid));
}

export function syncOfficialWarpAccount(
	userId: string,
	account: LegacyAccountEntry,
	source: OfficialWarpSource
): Promise<OfficialWarpStore> {
	const key = storageKey(userId, account.uid);
	const running = inflight.get(key);
	if (running) return running;

	const task = (async () => {
		let current = account;
		try {
			return await persistSnapshot(
				userId,
				account.uid,
				await fetchSnapshot(current),
				source
			);
		} catch (error) {
			if (!(error instanceof OfficialWarpError) || !error.auth)
				throw error;
			const accounts = await getLegacyAccounts(database, userId);
			const index = accounts.findIndex(item => item.uid === account.uid);
			if (index < 0) throw error;
			try {
				current = await refreshOfficialSession(
					userId,
					index,
					accounts[index]!
				);
				return persistSnapshot(
					userId,
					account.uid,
					await fetchSnapshot(current),
					source
				);
			} catch (sessionError) {
				if (
					!(sessionError instanceof OfficialWarpError) ||
					!sessionError.auth
				) {
					throw sessionError;
				}
			}
			const refreshed = await autoRefreshCookie(
				userId,
				index,
				accounts[index]!.cookie
			);
			if (!refreshed.success) throw error;
			current = (await getLegacyAccountAtIndex(database, userId, index))!;
			current = await refreshOfficialSession(userId, index, current);
			return persistSnapshot(
				userId,
				account.uid,
				await fetchSnapshot(current),
				source
			);
		}
	})();
	inflight.set(key, task);
	const cleanup = () => {
		if (inflight.get(key) === task) inflight.delete(key);
	};
	void task.then(cleanup, cleanup);
	return task;
}

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * IDs of quick.db rows that hold a bound account (same rule as getBoundUserIds),
 * selected inside SQLite so the whole table is never loaded into the heap.
 * Uses the live better-sqlite3 handle of the QuickDB instance (read-only SELECT).
 * Returns null when that handle is unavailable so the caller can fall back.
 */
export function listBoundUserIdsLight(db: any): string[] | null {
	const sql = db?.driver?.database;
	const table = db?.tableName;
	if (
		typeof sql?.prepare !== "function" ||
		typeof table !== "string" ||
		!/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)
	)
		return null;
	try {
		return sql
			.prepare(
				`SELECT ID FROM ${table}
         WHERE (json LIKE '%"characters":[{%' OR json LIKE '%"account":[{%')
           AND ((json_type(json,'$.account')='array' AND json_array_length(json,'$.account')>0)
             OR (json_type(json,'$.hoyolabs')='array' AND EXISTS (
                  SELECT 1 FROM json_each(${table}.json,'$.hoyolabs') h
                  WHERE json_type(h.value,'$.characters')='array' AND json_array_length(h.value,'$.characters')>0)))`
			)
			.all()
			.map((row: any) => String(row.ID));
	} catch {
		return null;
	}
}

async function listBackgroundAccounts() {
	const userIds =
		listBoundUserIdsLight(database) ??
		getBoundUserIds(await database.all());
	const accounts: Array<{
		userId: string;
		account: LegacyAccountEntry;
		lastSync: number;
	}> = [];
	for (const userId of userIds) {
		for (const account of await getLegacyAccounts(database, userId)) {
			if (
				account.invalid ||
				!account.cookie ||
				!/^\d{9,10}$/.test(account.uid)
			) {
				continue;
			}
			const saved = await getOfficialWarpStore(userId, account.uid);
			accounts.push({
				userId,
				account,
				lastSync: saved?.lastFullSyncAt
					? Date.parse(saved.lastFullSyncAt)
					: 0
			});
		}
	}
	return accounts.sort(
		(a, b) =>
			a.lastSync - b.lastSync ||
			a.userId.localeCompare(b.userId) ||
			a.account.uid.localeCompare(b.account.uid)
	);
}

async function backgroundLoop(): Promise<void> {
	const logger = new Logger("官方躍遷同步");
	for (;;) {
		const accounts = await listBackgroundAccounts();
		if (!accounts.length) {
			await delay(60 * 60 * 1000);
			continue;
		}
		const spacing = Math.max(5_000, Math.floor(WEEK_MS / accounts.length));
		logger.info(
			`開始分散同步 ${accounts.length} 個帳號，間隔 ${Math.round(spacing / 1000)} 秒`
		);
		for (const [index, entry] of accounts.entries()) {
			const started = Date.now();
			try {
				await syncOfficialWarpAccount(
					entry.userId,
					entry.account,
					"background"
				);
			} catch (error: any) {
				logger.error(
					`背景同步失敗 (${index + 1}/${accounts.length}): ${error?.message || error}`
				);
			}
			await delay(Math.max(0, spacing - (Date.now() - started)));
		}
	}
}

export function startOfficialWarpBackgroundSync(): void {
	if (backgroundStarted) return;
	backgroundStarted = true;
	void backgroundLoop().catch(error => {
		new Logger("官方躍遷同步").error(
			`背景循環停止: ${error?.message || error}`
		);
		backgroundStarted = false;
	});
}

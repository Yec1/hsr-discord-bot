export const CARD_POOL_ANNOUNCEMENT_CHECK_MS = 24 * 60 * 60 * 1000;
export const CARD_POOL_CACHE_ROOT = "hsrCardPoolCache";

export interface CardPoolCacheData {
	cur_game_version: string;
	avatar_card_pool_list: unknown[];
	equip_card_pool_list: unknown[];
}

interface CardPoolCacheEntry {
	fetchedAt: number;
	nextAnnouncementCheckAt?: number;
	nextScheduleBoundaryAt?: number | null;
	data: CardPoolCacheData;
}

interface CacheDb {
	get<T = unknown>(key: string): Promise<T | null | undefined> | T | null | undefined;
	set<T = unknown>(key: string, value: T): Promise<unknown> | unknown;
}

export type CardPoolDataSource = "network" | "fresh-cache" | "stale-cache";

export interface ResolveCardPoolOptions {
	db: CacheDb;
	lang: string;
	now?: number;
	hasAuthenticatedAccount?: boolean;
	fetcher: () => Promise<CardPoolCacheData>;
}

function normalizeLanguage(lang: string): string {
	return resolveBotLocale(lang);
}

function cacheKeys(lang: string): string[] {
	const canonical = normalizeLanguage(lang);
	const legacy =
		canonical === "tw"
			? ["zh-tw", "cht"]
			: canonical === "cn"
				? ["zh-cn", "chs"]
				: ["en-us", "en-gb"];
	return [canonical, ...legacy].map(key => `${CARD_POOL_CACHE_ROOT}.${key}`);
}

function isCardPoolData(value: unknown): value is CardPoolCacheData {
	if (!value || typeof value !== "object") return false;
	const data = value as Partial<CardPoolCacheData>;
	return (
		typeof data.cur_game_version === "string" &&
		Array.isArray(data.avatar_card_pool_list) &&
		Array.isArray(data.equip_card_pool_list)
	);
}

function isCacheEntry(value: unknown): value is CardPoolCacheEntry {
	if (!value || typeof value !== "object") return false;
	const entry = value as Partial<CardPoolCacheEntry>;
	return Number.isFinite(entry.fetchedAt) && isCardPoolData(entry.data);
}

function getPoolBoundaryMs(pool: unknown, now: number): number[] {
	if (!pool || typeof pool !== "object") return [];
	const value = pool as Record<string, unknown>;
	if (!value.time_info || typeof value.time_info !== "object") return [];
	const timeInfo = value.time_info as Record<string, unknown>;
	return [timeInfo.start_ts, timeInfo.end_ts]
		.map(raw => Number(raw) * 1000)
		.filter(timestamp => Number.isFinite(timestamp) && timestamp > now);
}

export function getNextCardPoolRefreshAt(
	data: CardPoolCacheData,
	now = Date.now()
): {
	nextAnnouncementCheckAt: number;
	nextScheduleBoundaryAt: number | null;
} {
	const boundaries = [
		...data.avatar_card_pool_list,
		...data.equip_card_pool_list
	].flatMap(pool => getPoolBoundaryMs(pool, now));
	return {
		nextAnnouncementCheckAt: now + CARD_POOL_ANNOUNCEMENT_CHECK_MS,
		nextScheduleBoundaryAt: boundaries.length ? Math.min(...boundaries) : null
	};
}

function getEffectiveRefreshAt(entry: CardPoolCacheEntry): number {
	const announcement =
		entry.nextAnnouncementCheckAt ??
		entry.fetchedAt + CARD_POOL_ANNOUNCEMENT_CHECK_MS;
	const boundary = entry.nextScheduleBoundaryAt;
	return Number.isFinite(boundary) ? Math.min(announcement, Number(boundary)) : announcement;
}

/** Refresh official `time_info.now` values for countdown rendering. */
export function prepareCardPoolDataForDisplay(
	data: CardPoolCacheData,
	nowMs = Date.now()
): CardPoolCacheData {
	const nowSeconds = String(Math.floor(nowMs / 1000));
	const refreshPools = (pools: unknown[]) =>
		pools.map(pool => {
			if (!pool || typeof pool !== "object") return pool;
			const value = pool as Record<string, unknown>;
			const timeInfo =
				value.time_info && typeof value.time_info === "object"
					? (value.time_info as Record<string, unknown>)
					: null;
			if (!timeInfo) return { ...value };
			return { ...value, time_info: { ...timeInfo, now: nowSeconds } };
		});
	return {
		...data,
		avatar_card_pool_list: refreshPools(data.avatar_card_pool_list),
		equip_card_pool_list: refreshPools(data.equip_card_pool_list)
	};
}

/**
 * Resolve public card-pool data through a language-scoped shared cache.
 * Account credentials are accepted only by the caller-owned fetcher and are
 * never part of the persisted cache entry.
 */
export async function resolveCardPoolData(
	options: ResolveCardPoolOptions
): Promise<{ data: CardPoolCacheData; source: CardPoolDataSource }> {
	const now = options.now ?? Date.now();
	const [key, ...legacyKeys] = cacheKeys(options.lang);
	let candidate = await options.db.get<unknown>(key!);
	if (!isCacheEntry(candidate)) {
		for (const legacyKey of legacyKeys) {
			candidate = await options.db.get<unknown>(legacyKey);
			if (isCacheEntry(candidate)) break;
		}
	}
	const cached = isCacheEntry(candidate) ? candidate : null;

	if (cached && now < getEffectiveRefreshAt(cached)) {
		return { data: cached.data, source: "fresh-cache" };
	}

	if (options.hasAuthenticatedAccount) {
		try {
			const data = await options.fetcher();
			if (!isCardPoolData(data)) throw new Error("官方 API 未回傳有效卡池資料");
			const refresh = getNextCardPoolRefreshAt(data, now);
			await options.db.set<CardPoolCacheEntry>(key!, {
				fetchedAt: now,
				...refresh,
				data
			});
			return { data, source: "network" };
		} catch (error) {
			if (!cached) throw error;
		}
	}

	if (cached) return { data: cached.data, source: "stale-cache" };
	throw new Error("尚無可用的卡池快取，請由已綁定帳號的使用者先查詢一次");
}
import { resolveBotLocale } from "@/utilities/core/i18n.js";

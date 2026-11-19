export interface RedeemCookieDb {
	get<T = unknown>(
		key: string
	): Promise<T | null | undefined> | T | null | undefined;
	set<T = unknown>(key: string, value: T): Promise<unknown> | unknown;
	delete(key: string): Promise<unknown> | unknown;
}

export interface RedeemCookieState {
	invalid: boolean;
	needsCookieUpdate: boolean;
	lastRefreshAttempt: number | null;
	legacyMigrated: boolean;
}

const key = (uid: string, field: string) => `${uid}.${field}`;
const migrationLocks = new WeakMap<object, Map<string, Promise<void>>>();

async function withMigrationLock(
	db: RedeemCookieDb,
	uid: string,
	operation: () => Promise<void>
): Promise<void> {
	const owner = db as object;
	let locks = migrationLocks.get(owner);
	if (!locks) {
		locks = new Map<string, Promise<void>>();
		migrationLocks.set(owner, locks);
	}

	const previous = locks.get(uid) ?? Promise.resolve();
	let release!: () => void;
	const current = new Promise<void>(resolve => {
		release = resolve;
	});
	locks.set(uid, current);

	await previous;
	try {
		await operation();
	} finally {
		release();
		if (locks.get(uid) === current) locks.delete(uid);
	}
}

export async function getRedeemCookieState(
	db: RedeemCookieDb,
	uid: string
): Promise<RedeemCookieState> {
	const [invalid, needsCookieUpdate, lastRefreshAttempt, legacyMigrated] =
		await Promise.all([
			db.get(key(uid, "redeemInvalid")),
			db.get(key(uid, "redeemNeedsCookieUpdate")),
			db.get(key(uid, "redeemLastCookieRefreshAttempt")),
			db.get(key(uid, "redeemStateMigrated"))
		]);
	return {
		invalid: invalid === true,
		needsCookieUpdate: needsCookieUpdate === true,
		lastRefreshAttempt: Number.isFinite(Number(lastRefreshAttempt))
			? Number(lastRefreshAttempt)
			: null,
		legacyMigrated: legacyMigrated === true
	};
}

export async function migrateLegacyRedeemCookieState(
	db: RedeemCookieDb,
	uid: string
): Promise<void> {
	await withMigrationLock(db, uid, async () => {
		const state = await getRedeemCookieState(db, uid);
		if (state.legacyMigrated) return;
		const [legacyInvalid, legacyNeedsUpdate, legacyLastAttempt] =
			await Promise.all([
				db.get(key(uid, "cookieExpired")),
				db.get(key(uid, "needsCookieUpdate")),
				db.get(key(uid, "lastCookieRefreshAttempt"))
			]);
		if (legacyInvalid === true) await db.set(key(uid, "redeemInvalid"), true);
		if (legacyNeedsUpdate === true)
			await db.set(key(uid, "redeemNeedsCookieUpdate"), true);
		if (Number.isFinite(Number(legacyLastAttempt)))
			await db.set(
				key(uid, "redeemLastCookieRefreshAttempt"),
				Number(legacyLastAttempt)
			);
		await db.delete(key(uid, "cookieExpired"));
		await db.delete(key(uid, "needsCookieUpdate"));
		await db.delete(key(uid, "lastCookieRefreshAttempt"));
		await db.set(key(uid, "redeemStateMigrated"), true);
	});
}

export async function setRedeemCookieInvalid(
	db: RedeemCookieDb,
	uid: string,
	invalid: boolean
): Promise<void> {
	await db.set(key(uid, "redeemInvalid"), invalid);
}

export async function setRedeemNeedsCookieUpdate(
	db: RedeemCookieDb,
	uid: string,
	needsUpdate: boolean
): Promise<void> {
	await db.set(key(uid, "redeemNeedsCookieUpdate"), needsUpdate);
}

export async function setRedeemRefreshAttempt(
	db: RedeemCookieDb,
	uid: string,
	at: number
): Promise<void> {
	await db.set(key(uid, "redeemLastCookieRefreshAttempt"), at);
}

export type CookieRefreshScope = "general" | "redeem";

export async function applyCookieRefreshState(
	db: RedeemCookieDb,
	uid: string,
	scope: CookieRefreshScope,
	success: boolean
): Promise<void> {
	if (scope === "redeem") {
		if (success) {
			await db.delete(key(uid, "redeemInvalid"));
			await db.delete(key(uid, "redeemNeedsCookieUpdate"));
			await db.delete(key(uid, "redeemLastCookieRefreshAttempt"));
		}
		return;
	}

	if (success) {
		await db.delete(key(uid, "cookieExpired"));
		await db.delete(key(uid, "needsCookieUpdate"));
		await db.delete(key(uid, "lastCookieRefreshAttempt"));
	}
	// Failures remain retryable. Callers may set a scoped needs-manual flag only
	// when they have explicit evidence that human intervention is required.
}

export async function clearRedeemCookieState(
	db: RedeemCookieDb,
	uid: string
): Promise<void> {
	await db.delete(key(uid, "redeemInvalid"));
	await db.delete(key(uid, "redeemNeedsCookieUpdate"));
	await db.delete(key(uid, "redeemLastCookieRefreshAttempt"));
	await db.set(key(uid, "redeemStateMigrated"), true);
}

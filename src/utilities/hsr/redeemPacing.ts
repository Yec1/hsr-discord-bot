import { redeemStore, REDEEM_POLICY } from "../core/redeemEngine.js";

/**
 * HoYoverse rejects a code redemption with retcode -2016 ("redemption in
 * cooldown") when it arrives too soon after the account's previous counted
 * redemption. Measured on production data (auto_redeem_v2, Dec 2026): every
 * attempt <= 4.36 s after a counted reply got -2016, none >= 4.997 s did.
 * Replies -2016 and auth failures (-100/-1071) do not start a new window.
 */
export const REDEEM_COOLDOWN_MS = 5000;
export const COOLDOWN_RETCODE = -2016;
export const MAX_COOLDOWN_RETRIES = 2;
const NOT_COUNTED = new Set([COOLDOWN_RETCODE, -100, -1071]);

export interface PacerDeps {
	now?: () => number;
	sleep?: (ms: number) => Promise<void>;
	/** Earliest send time another process (auto engine, other shard) asked for. */
	sharedNextAt?: () => number;
	/** Publish our own next allowed send time to other processes. */
	markShared?: (until: number) => void;
}

/** Spaces one account's redemptions so none lands inside HoYoverse's cooldown. */
export class RedeemPacer {
	private nextAt = 0;
	private now: () => number;
	private sleep: (ms: number) => Promise<void>;
	constructor(private deps: PacerDeps = {}) {
		this.now = deps.now ?? Date.now;
		this.sleep =
			deps.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
	}
	/** Waits for the cooldown, sends, and retries the same code on -2016. */
	async run<T extends { retcode?: number }>(send: () => Promise<T>): Promise<T> {
		for (let attempt = 0; ; attempt++) {
			await this.waitTurn();
			let reply: T;
			try {
				reply = await send();
			} catch (error) {
				// Unknown whether HoYoverse counted it: assume it did.
				this.counted();
				throw error;
			}
			if (!NOT_COUNTED.has(reply.retcode as number)) this.counted();
			if (reply.retcode !== COOLDOWN_RETCODE || attempt >= MAX_COOLDOWN_RETRIES)
				return reply;
			// The counted attempt that blocked us is unknown (other process): wait a full window.
			this.nextAt = Math.max(this.nextAt, this.now() + REDEEM_COOLDOWN_MS);
		}
	}
	private async waitTurn() {
		for (;;) {
			let shared = this.deps.sharedNextAt?.() ?? 0;
			// Farther ahead than one engine gap is a retry backoff, not a cooldown: ignore it.
			if (shared - this.now() > REDEEM_POLICY.accountGap) shared = 0;
			const target = Math.max(this.nextAt, shared);
			const delay = target - this.now();
			if (delay <= 0) return;
			await this.sleep(delay);
		}
	}
	private counted() {
		this.nextAt = this.now() + REDEEM_COOLDOWN_MS;
		this.deps.markShared?.(this.nextAt);
	}
}

/**
 * Pacer for one game UID that shares its window with the auto-redeem engine and
 * other shards through auto_redeem_accounts.next_at (the engine already waits on it).
 */
export function accountPacer(db: any, uid: string, deps: PacerDeps = {}) {
	let store: ReturnType<typeof redeemStore> | null = null;
	if (!uid) return new RedeemPacer(deps);
	try {
		store = redeemStore(db);
	} catch {}
	return new RedeemPacer({
		sharedNextAt: () => {
			try {
				return Number(
					store?.sql
						.prepare("SELECT next_at FROM auto_redeem_accounts WHERE uid=?")
						.get(uid)?.next_at ?? 0
				);
			} catch {
				return 0;
			}
		},
		markShared: until => {
			try {
				store?.cooldown(uid, until);
			} catch {}
		},
		...deps
	});
}

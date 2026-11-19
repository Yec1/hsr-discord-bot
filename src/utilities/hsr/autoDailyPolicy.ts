export interface DailyAuthErrorLike {
	message?: unknown;
	code?: unknown;
	retcode?: unknown;
}

const AUTH_CODES = new Set([-100, -1071, 10001, -10001]);
const AUTH_PATTERNS = [
	"尚未登入",
	"尚未登录",
	"not logged in",
	"未登入",
	"未登录",
	"登入失敗",
	"登录失败",
	"login failed",
	"cookie 已過期",
	"cookie 已过期",
	"cookie expired",
	"無效的 cookie",
	"无效的 cookie",
	"invalid cookie",
	"token expired"
];

export function isDailyAccountExpiredError(
	error: DailyAuthErrorLike
): boolean {
	const code = Number(error.code ?? error.retcode);
	if (code === -100) return true;
	const message = String(error.message ?? "").toLowerCase();
	return /尚未登入|尚未登录|not logged in/.test(message);
}

/** Only an explicit daily-endpoint auth failure may invalidate general Cookie use. */
export function isDailyAuthenticationError(
	error: DailyAuthErrorLike
): boolean {
	const code = Number(error.code ?? error.retcode);
	if (Number.isFinite(code) && AUTH_CODES.has(code)) return true;
	const message = String(error.message ?? "").toLowerCase();
	return AUTH_PATTERNS.some(pattern => message.includes(pattern));
}

export function shouldInvalidateGeneralAfterDailyRefresh(input: {
	initialError: DailyAuthErrorLike;
	refreshSucceeded: boolean;
	refreshError?: DailyAuthErrorLike;
	retryError?: DailyAuthErrorLike;
}): boolean {
	if (!isDailyAuthenticationError(input.initialError)) return false;
	if (!input.refreshSucceeded) {
		const refreshError = input.refreshError ?? input.retryError;
		return refreshError
			? isDailyAuthenticationError(refreshError)
			: true;
	}
	return Boolean(
		input.retryError && isDailyAuthenticationError(input.retryError)
	);
}

export interface ScheduledDailyOutcome {
	success: number;
	alreadySigned: number;
	/** A legacy invalid account completed its one-time classification probe. */
	legacyProbeCompleted?: boolean;
	notificationDelivered?: boolean;
}

/** API completion, not Discord delivery, controls whether today's run is recorded. */
export function shouldMarkScheduledDailyProcessed(
	outcome: ScheduledDailyOutcome
): boolean {
	return (
		outcome.success + outcome.alreadySigned > 0 ||
		outcome.legacyProbeCompleted === true
	);
}

/**
 * Per-user, per-day record of scheduled runs in which no account succeeded.
 * Stored beside the user's other auto-daily state; absent/legacy records mean
 * "no failed attempt yet today".
 */
export interface DailyRetryState {
	/** Day key the record belongs to (the user's own date key). */
	date: string;
	/** Failed runs so far that day. */
	attempts: number;
	/** Epoch ms of the latest failed run. */
	lastAttemptAt: number;
	/** A failure notice was already sent to the user today. */
	noticeSent?: boolean;
	/** Skipped/invalid-account warnings were already logged today. */
	warned?: boolean;
}

const HOUR_MS = 60 * 60 * 1000;
/** Hourly job jitter allowance so a run a few minutes early is not skipped. */
const RETRY_JITTER_MS = 5 * 60 * 1000;
/** Minimum gap before the 2nd attempt (next hourly run, never the same hour). */
export const DAILY_RETRY_SECOND_GAP_MS = 30 * 60 * 1000;
/** Minimum gap before the 3rd (last) attempt. */
export const DAILY_RETRY_THIRD_GAP_MS = 6 * HOUR_MS - RETRY_JITTER_MS;
export const DAILY_MAX_ATTEMPTS = 3;

/** Today's state, or undefined when nothing failed today / record is unusable. */
export function readDailyRetryState(
	raw: unknown,
	dateKey: string
): DailyRetryState | undefined {
	if (!raw || typeof raw !== "object") return undefined;
	const r = raw as Partial<DailyRetryState>;
	if (r.date !== dateKey) return undefined;
	const attempts = Number(r.attempts);
	const lastAttemptAt = Number(r.lastAttemptAt);
	if (!Number.isFinite(attempts) || attempts < 1) return undefined;
	return {
		date: dateKey,
		attempts,
		lastAttemptAt: Number.isFinite(lastAttemptAt) ? lastAttemptAt : 0,
		noticeSent: r.noticeSent === true,
		warned: r.warned === true
	};
}

/** Attempts: 1st always; 2nd on the next hourly run; 3rd only 6h after; then stop. */
export function shouldRetryScheduledDaily(
	raw: unknown,
	dateKey: string,
	nowMs: number
): boolean {
	const state = readDailyRetryState(raw, dateKey);
	if (!state) return true;
	if (state.attempts >= DAILY_MAX_ATTEMPTS) return false;
	const gap =
		state.attempts === 1
			? DAILY_RETRY_SECOND_GAP_MS
			: DAILY_RETRY_THIRD_GAP_MS;
	return nowMs - state.lastAttemptAt >= gap;
}

/** New state after a run; null (clear the record) when the run counted as processed. */
export function nextDailyRetryState(
	raw: unknown,
	dateKey: string,
	nowMs: number,
	processed: boolean,
	flags: { noticeSent?: boolean; warned?: boolean } = {}
): DailyRetryState | null {
	if (processed) return null;
	const prev = readDailyRetryState(raw, dateKey);
	return {
		date: dateKey,
		attempts: (prev?.attempts ?? 0) + 1,
		lastAttemptAt: nowMs,
		noticeSent: prev?.noticeSent === true || flags.noticeSent === true,
		warned: prev?.warned === true || flags.warned === true
	};
}

/**
 * Legacy invalid accounts are passively checked on their normal AutoDaily turn.
 * Missing credentials are the only preflight skip.
 */
export function shouldAttemptScheduledDaily(
	account: {
		uid?: unknown;
		cookie?: unknown;
		invalid?: unknown;
		legacyInvalidProbeCompleted?: boolean;
	},
	options: { allowLegacyInvalidRecovery?: boolean } = {
		allowLegacyInvalidRecovery: false
	}
): boolean {
	const hasCredentials = Boolean(
		String(account.uid ?? "").trim() && String(account.cookie ?? "").trim()
	);
	if (!hasCredentials) return false;
	if (
		account.invalid === true &&
		(options.allowLegacyInvalidRecovery === false ||
			account.legacyInvalidProbeCompleted === true)
	) {
		return false;
	}
	return true;
}

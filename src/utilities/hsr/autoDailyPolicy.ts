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

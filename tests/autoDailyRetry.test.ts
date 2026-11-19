import {
	nextDailyRetryState,
	readDailyRetryState,
	shouldRetryScheduledDaily
} from "@/utilities/hsr/autoDailyPolicy";

const HOUR = 3600_000;
const DAY = "2026-11-19";
const T0 = Date.UTC(2026, 10, 19, 5, 0, 20);

describe("AutoDaily failed-attempt retry policy", () => {
	it("allows the first attempt when nothing is stored", () => {
		expect(shouldRetryScheduledDaily(undefined, DAY, T0)).toBe(true);
		expect(shouldRetryScheduledDaily(null, DAY, T0)).toBe(true);
	});

	it("allows a second attempt on the next hourly run, not within the same hour", () => {
		const s1 = nextDailyRetryState(undefined, DAY, T0, false)!;
		expect(s1.attempts).toBe(1);
		expect(shouldRetryScheduledDaily(s1, DAY, T0 + 5 * 60_000)).toBe(false);
		expect(shouldRetryScheduledDaily(s1, DAY, T0 + HOUR)).toBe(true);
	});

	it("allows a third attempt only after 6 hours, then no fourth", () => {
		const s1 = nextDailyRetryState(undefined, DAY, T0, false)!;
		const t1 = T0 + HOUR;
		const s2 = nextDailyRetryState(s1, DAY, t1, false)!;
		expect(s2.attempts).toBe(2);
		expect(shouldRetryScheduledDaily(s2, DAY, t1 + HOUR)).toBe(false);
		expect(shouldRetryScheduledDaily(s2, DAY, t1 + 5 * HOUR)).toBe(false);
		expect(shouldRetryScheduledDaily(s2, DAY, t1 + 6 * HOUR)).toBe(true);
		const t2 = t1 + 6 * HOUR;
		const s3 = nextDailyRetryState(s2, DAY, t2, false)!;
		expect(s3.attempts).toBe(3);
		expect(shouldRetryScheduledDaily(s3, DAY, t2 + HOUR)).toBe(false);
		expect(shouldRetryScheduledDaily(s3, DAY, t2 + 20 * HOUR)).toBe(false);
	});

	it("resets on a new day", () => {
		const s = { date: DAY, attempts: 3, lastAttemptAt: T0 };
		expect(shouldRetryScheduledDaily(s, DAY, T0 + HOUR)).toBe(false);
		expect(shouldRetryScheduledDaily(s, "2026-11-20", T0 + HOUR)).toBe(true);
		const next = nextDailyRetryState(s, "2026-11-20", T0 + 24 * HOUR, false)!;
		expect(next.attempts).toBe(1);
		expect(next.noticeSent).toBe(false);
		expect(next.warned).toBe(false);
	});

	it("clears the state on a processed (success / already signed) run", () => {
		const s1 = nextDailyRetryState(undefined, DAY, T0, false)!;
		expect(nextDailyRetryState(s1, DAY, T0 + HOUR, true)).toBeNull();
	});

	it("keeps notice and warning flags sticky across attempts that day", () => {
		const s1 = nextDailyRetryState(undefined, DAY, T0, false, {
			noticeSent: true,
			warned: true
		})!;
		const s2 = nextDailyRetryState(s1, DAY, T0 + HOUR, false, {})!;
		expect(s2.noticeSent).toBe(true);
		expect(s2.warned).toBe(true);
		expect(readDailyRetryState(s2, DAY)?.noticeSent).toBe(true);
	});

	it("treats legacy or malformed records as no failed attempt", () => {
		expect(readDailyRetryState({}, DAY)).toBeUndefined();
		expect(readDailyRetryState("x", DAY)).toBeUndefined();
		expect(readDailyRetryState({ date: DAY }, DAY)).toBeUndefined();
		expect(shouldRetryScheduledDaily({}, DAY, T0)).toBe(true);
		const s = nextDailyRetryState({}, DAY, T0, false)!;
		expect(s.attempts).toBe(1);
	});
});

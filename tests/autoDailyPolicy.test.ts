import {
	isDailyAccountExpiredError,
	isDailyAuthenticationError,
	shouldAttemptScheduledDaily,
	shouldInvalidateGeneralAfterDailyRefresh,
	shouldMarkScheduledDailyProcessed
} from "@/utilities/hsr/autoDailyPolicy";

describe("HSR AutoDaily invalid recovery policy", () => {
	it("rechecks a legacy invalid account during its normal scheduled turn", () => {
		expect(
			shouldAttemptScheduledDaily(
				{
					uid: "800000001",
					cookie: "ltuid_v2=1; ltoken_v2=token",
										invalid: true,
										legacyInvalidProbeCompleted: false
									},
									{ allowLegacyInvalidRecovery: true }
			)
		).toBe(true);
	});

	it("waits for the original scheduled hour before probing a legacy invalid account", () => {
		expect(
			shouldAttemptScheduledDaily(
				{
					uid: "800000001",
					cookie: "ltuid_v2=1; ltoken_v2=token",
										invalid: true,
										legacyInvalidProbeCompleted: false
									},
									{ allowLegacyInvalidRecovery: false }
			)
		).toBe(false);
		expect(
			shouldAttemptScheduledDaily(
				{
					uid: "800000002",
					cookie: "ltuid_v2=2; ltoken_v2=token",
					invalid: false
				},
				{ allowLegacyInvalidRecovery: false }
			)
		).toBe(true);
	});

	it("skips only accounts missing UID or Cookie", () => {
		expect(shouldAttemptScheduledDaily({ uid: "", cookie: "token" })).toBe(
			false
		);
		expect(
			shouldAttemptScheduledDaily({ uid: "800000001", cookie: "" })
		).toBe(false);
	});

		it("does not probe an invalid account again after its one-time probe", () => {
			expect(
				shouldAttemptScheduledDaily(
					{
						uid: "800000001",
						cookie: "ltuid_v2=1; ltoken_v2=token",
						invalid: true,
						legacyInvalidProbeCompleted: true
					},
					{ allowLegacyInvalidRecovery: true }
				)
			).toBe(false);
		});

		it("recognizes a direct -100 daily response as a whole-account expiration", () => {
			expect(isDailyAccountExpiredError({ code: -100, message: "尚未登入" })).toBe(true);
			expect(isDailyAccountExpiredError({ message: "request timed out" })).toBe(false);
		});

		it("recognizes explicit daily authentication errors", () => {
		expect(
			isDailyAuthenticationError({ code: -100, message: "尚未登入" })
		).toBe(true);
		expect(isDailyAuthenticationError({ retcode: 10001 })).toBe(true);
		expect(isDailyAuthenticationError({ message: "Invalid cookie" })).toBe(
			true
		);
	});

	it("invalidates general state only when the final daily outcome confirms auth failure", () => {
		expect(
			shouldInvalidateGeneralAfterDailyRefresh({
				initialError: { code: -100 },
				refreshSucceeded: false
			})
		).toBe(true);
		expect(
			shouldInvalidateGeneralAfterDailyRefresh({
				initialError: { code: -100 },
				refreshSucceeded: true,
				retryError: { retcode: 10001 }
			})
		).toBe(true);
	});

	it("does not invalidate when refreshed daily retry fails transiently", () => {
		expect(
			shouldInvalidateGeneralAfterDailyRefresh({
				initialError: { code: -100 },
				refreshSucceeded: true,
				retryError: { message: "network error" }
			})
		).toBe(false);
		expect(
			shouldInvalidateGeneralAfterDailyRefresh({
				initialError: { message: "network error" },
				refreshSucceeded: false
			})
		).toBe(false);
	});

	it("does not invalidate when the cookie refresh itself fails with a transient error", () => {
		expect(
			shouldInvalidateGeneralAfterDailyRefresh({
				initialError: { code: -100 },
				refreshSucceeded: false,
				retryError: { code: 500, message: "HTTP 500" }
			})
		).toBe(false);
	});

	it("does not invalidate general Cookie state on transient failures", () => {
		expect(
			isDailyAuthenticationError({
				message: "Request timed out after 10000ms"
			})
		).toBe(false);
		expect(isDailyAuthenticationError({ message: "network error" })).toBe(
			false
		);
		expect(
			isDailyAuthenticationError({ code: 500, message: "server error" })
		).toBe(false);
	});

		it("marks a completed legacy probe as processed even without a sign-in success", () => {
			expect(
				shouldMarkScheduledDailyProcessed({
					success: 0,
					alreadySigned: 0,
					legacyProbeCompleted: true
				})
			).toBe(true);
		});

		it("marks successful daily API work processed even when notification delivery fails", () => {
		expect(
			shouldMarkScheduledDailyProcessed({
				success: 1,
				alreadySigned: 0,
				notificationDelivered: false
			})
		).toBe(true);
		expect(
			shouldMarkScheduledDailyProcessed({
				success: 0,
				alreadySigned: 1,
				notificationDelivered: false
			})
		).toBe(true);
		expect(
			shouldMarkScheduledDailyProcessed({
				success: 0,
				alreadySigned: 0,
				notificationDelivered: true
			})
		).toBe(false);
	});
});

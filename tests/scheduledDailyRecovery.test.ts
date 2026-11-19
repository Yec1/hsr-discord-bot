import { createFakeDb } from "./helpers/fakeDb";
import {
	getCharacter,
	markHoyolabInvalid,
	upsertCharacter,
	upsertHoyolab
} from "@/utilities/accountStore";
import {
	getRedeemCookieState,
	setRedeemCookieInvalid
} from "@/utilities/core/redeemCookieState";
import {
	hasLegacyInvalidProbeCompleted
} from "@/utilities/core/dailyAuthState";
import { recoverScheduledDailyValidity } from "@/utilities/hsr/scheduledDailyRecovery";

const COOKIE = "ltuid_v2=11111111; ltoken_v2=test";

describe("scheduled daily passive recovery", () => {
	it("migrates legacy redeem evidence before restoring general validity", async () => {
		const db = createFakeDb({
			"800000001": { cookieExpired: true, needsCookieUpdate: true }
		});
		await upsertHoyolab(db, "u1", { ltuid_v2: "11111111", cookie: COOKIE });
		await upsertCharacter(db, "u1", "11111111", {
			uid: "800000001",
			nickname: "A1",
			region: null,
			lastUpdate: "2026-08-14T00:00:00.000Z",
			invalid: true
		});
		await markHoyolabInvalid(db, "u1", "11111111", true);

		await recoverScheduledDailyValidity(db, "u1", "800000001");

		const binding = await getCharacter(db, "u1", "800000001");
		expect(binding?.hoyolab.invalid).toBe(false);
		expect(binding?.character.invalid).toBe(false);
		expect(await getRedeemCookieState(db, "800000001")).toMatchObject({
			invalid: true,
			needsCookieUpdate: true,
			legacyMigrated: true
		});
		expect(await db.has("800000001.cookieExpired")).toBe(false);
		expect(await db.has("800000001.needsCookieUpdate")).toBe(false);
	});

	it("restores general validity without clearing redeem invalid", async () => {
		const db = createFakeDb();
		await upsertHoyolab(db, "u1", { ltuid_v2: "11111111", cookie: COOKIE });
		await upsertCharacter(db, "u1", "11111111", {
			uid: "800000001",
			nickname: "A1",
			region: null,
			lastUpdate: "2026-08-14T00:00:00.000Z",
			invalid: true
		});
		await markHoyolabInvalid(db, "u1", "11111111", true);
		await setRedeemCookieInvalid(db, "800000001", true);

		await recoverScheduledDailyValidity(db, "u1", "800000001");

		const binding = await getCharacter(db, "u1", "800000001");
		expect(binding?.hoyolab.invalid).toBe(false);
		expect(binding?.character.invalid).toBe(false);
		expect((await getRedeemCookieState(db, "800000001")).invalid).toBe(
			true
		);
	});

	it("marks the legacy probe complete without clearing redeem invalid", async () => {
		const db = createFakeDb();
		await upsertHoyolab(db, "u1", { ltuid_v2: "11111111", cookie: COOKIE });
		await upsertCharacter(db, "u1", "11111111", {
			uid: "800000001",
			nickname: "A1",
			region: null,
			lastUpdate: "2026-08-14T00:00:00.000Z",
			invalid: true
		});
		await markHoyolabInvalid(db, "u1", "11111111", true);
		await setRedeemCookieInvalid(db, "800000001", true);

		await recoverScheduledDailyValidity(db, "u1", "800000001", {
			markLegacyProbeDone: true
		});

		expect(
			await hasLegacyInvalidProbeCompleted(db, "u1", "11111111")
		).toBe(true);
		expect((await getRedeemCookieState(db, "800000001")).invalid).toBe(true);
	});
});

import { createFakeDb } from "./helpers/fakeDb";
import {
	clearRedeemCookieState,
	getRedeemCookieState,
	migrateLegacyRedeemCookieState,
	setRedeemCookieInvalid,
	applyCookieRefreshState
} from "@/utilities/core/redeemCookieState";

describe("redeem Cookie state isolation", () => {
	it("migrates legacy redeem flags once without deleting general legacy evidence", async () => {
		const db = createFakeDb({
			"800000001": {
				cookieExpired: true,
				needsCookieUpdate: true,
				lastCookieRefreshAttempt: 123
			}
		});

		await migrateLegacyRedeemCookieState(db, "800000001");

		expect(await getRedeemCookieState(db, "800000001")).toEqual({
			invalid: true,
			needsCookieUpdate: true,
			lastRefreshAttempt: 123,
			legacyMigrated: true
		});
		expect(await db.has("800000001.cookieExpired")).toBe(false);
		expect(await db.has("800000001.needsCookieUpdate")).toBe(false);
		expect(await db.has("800000001.lastCookieRefreshAttempt")).toBe(false);
	});

	it("does not reimport legacy invalid after redeem succeeds", async () => {
		const db = createFakeDb({
			"800000001": { cookieExpired: true }
		});
		await migrateLegacyRedeemCookieState(db, "800000001");
		await clearRedeemCookieState(db, "800000001");
		await migrateLegacyRedeemCookieState(db, "800000001");

		expect(await getRedeemCookieState(db, "800000001")).toEqual({
			invalid: false,
			needsCookieUpdate: false,
			lastRefreshAttempt: null,
			legacyMigrated: true
		});
		expect(await db.has("800000001.cookieExpired")).toBe(false);
	});

	it("serializes nested writes during migration", async () => {
		const inner = createFakeDb({
			"800000001": {
				cookieExpired: true,
				needsCookieUpdate: true,
				lastCookieRefreshAttempt: 123
			}
		});
		let activeWrites = 0;
		let maxConcurrentWrites = 0;
		const delayedDb = {
			get: inner.get,
			async set<T>(key: string, value: T) {
				activeWrites++;
				maxConcurrentWrites = Math.max(
					maxConcurrentWrites,
					activeWrites
				);
				await new Promise(resolve => setTimeout(resolve, 2));
				await inner.set(key, value);
				activeWrites--;
			},
			async delete(key: string) {
				activeWrites++;
				maxConcurrentWrites = Math.max(
					maxConcurrentWrites,
					activeWrites
				);
				await new Promise(resolve => setTimeout(resolve, 2));
				await inner.delete(key);
				activeWrites--;
			}
		};

		await migrateLegacyRedeemCookieState(delayedDb, "800000001");

		expect(maxConcurrentWrites).toBe(1);
		expect(await getRedeemCookieState(delayedDb, "800000001")).toEqual({
			invalid: true,
			needsCookieUpdate: true,
			lastRefreshAttempt: 123,
			legacyMigrated: true
		});
	});

	it("serializes concurrent migrations for the same account", async () => {
		const inner = createFakeDb({
			"800000001": {
				cookieExpired: true,
				needsCookieUpdate: true,
				lastCookieRefreshAttempt: 123
			}
		});
		let activeWrites = 0;
		let maxConcurrentWrites = 0;
		const delayedDb = {
			get: inner.get,
			async set<T>(key: string, value: T) {
				activeWrites++;
				maxConcurrentWrites = Math.max(maxConcurrentWrites, activeWrites);
				await new Promise(resolve => setTimeout(resolve, 2));
				await inner.set(key, value);
				activeWrites--;
			},
			async delete(key: string) {
				activeWrites++;
				maxConcurrentWrites = Math.max(maxConcurrentWrites, activeWrites);
				await new Promise(resolve => setTimeout(resolve, 2));
				await inner.delete(key);
				activeWrites--;
			}
		};

		await Promise.all([
			migrateLegacyRedeemCookieState(delayedDb, "800000001"),
			migrateLegacyRedeemCookieState(delayedDb, "800000001")
		]);

		expect(maxConcurrentWrites).toBe(1);
		expect(await getRedeemCookieState(delayedDb, "800000001")).toEqual({
			invalid: true,
			needsCookieUpdate: true,
			lastRefreshAttempt: 123,
			legacyMigrated: true
		});
	});

	it("applies refresh results only to the selected feature scope", async () => {
		const db = createFakeDb({
			"800000001": {
				cookieExpired: true,
				needsCookieUpdate: true,
				redeemInvalid: true,
				redeemNeedsCookieUpdate: true
			}
		});

		await applyCookieRefreshState(db, "800000001", "redeem", true);
		expect(await db.get("800000001.cookieExpired")).toBe(true);
		expect(await db.get("800000001.needsCookieUpdate")).toBe(true);
		expect((await getRedeemCookieState(db, "800000001")).invalid).toBe(false);
		expect(
			(await getRedeemCookieState(db, "800000001")).needsCookieUpdate
		).toBe(false);

		await applyCookieRefreshState(db, "800000001", "redeem", false);
		expect(await db.get("800000001.cookieExpired")).toBe(true);
		expect(
			(await getRedeemCookieState(db, "800000001")).needsCookieUpdate
		).toBe(false);

		await applyCookieRefreshState(db, "800000002", "general", false);
		expect(await db.has("800000002.needsCookieUpdate")).toBe(false);
	});

	it("marks only redeem invalid and never writes the general legacy key", async () => {
		const db = createFakeDb();
		await setRedeemCookieInvalid(db, "800000001", true);

		expect((await getRedeemCookieState(db, "800000001")).invalid).toBe(
			true
		);
		expect(await db.has("800000001.cookieExpired")).toBe(false);
	});
});

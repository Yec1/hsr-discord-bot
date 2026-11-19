import Database from "better-sqlite3";
import {
	redeemStore,
	reserveRedeemSlot
} from "../src/utilities/core/redeemEngine";
import { resolveHsrRegion } from "../src/utilities/mimo/region";

test("Mimo and public redemption share an atomic per-UID cooldown", () => {
	const sql = new Database(":memory:");
	const publicStore = redeemStore({ driver: { database: sql } });
	const mimoStore = redeemStore({ driver: { database: sql } });
	expect(reserveRedeemSlot(publicStore, "800000001", 1000)).toBe(true);
	expect(reserveRedeemSlot(mimoStore, "800000001", 1000)).toBe(false);
	expect(reserveRedeemSlot(mimoStore, "800000002", 1000)).toBe(true);
	expect(reserveRedeemSlot(mimoStore, "800000001", 11000)).toBe(true);
	sql.close();
});
test("HSR region keeps the bound server and rejects unknown UIDs instead of guessing Asia", () => {
	expect(resolveHsrRegion("1234567890", "prod_official_usa")).toBe(
		"prod_official_usa"
	);
	expect(() => resolveHsrRegion("1234567890")).toThrow("Unknown HSR region");
});

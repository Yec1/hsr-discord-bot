jest.mock("@/index.js", () => ({ database: { all: jest.fn(), get: jest.fn(), set: jest.fn() } }));
jest.mock("@/utilities/index.js", () => ({ autoRefreshCookie: jest.fn() }));
jest.mock("@/utilities/core/logger.js", () => ({ __esModule: true, default: class { info = jest.fn(); error = jest.fn(); } }));

import { listBoundUserIdsLight } from "@/utilities/hsr/officialWarp.js";
import { getBoundUserIds } from "@/utilities/accountStore.js";

function quickDb() {
	const SQLite = require("better-sqlite3");
	const sql = new SQLite(":memory:");
	sql.exec("CREATE TABLE json (ID TEXT PRIMARY KEY, json TEXT)");
	return { driver: { database: sql }, tableName: "json" };
}

test("light enumeration selects exactly the rows getBoundUserIds would", () => {
	const db = quickDb();
	const rows: Record<string, unknown> = {
		canonical: { hoyolabs: [{ characters: [{ uid: "800000001" }] }] },
		legacy: { account: [{ uid: "800000002", cookie: "c" }] },
		emptyChars: { hoyolabs: [{ characters: [] }] },
		emptyLegacy: { account: [] },
		unrelated: { language: "tw", redeemedCodes: ["A"] },
		autoRedeem: { someone: { channelId: "1" } },
		mixed: { hoyolabs: [{ characters: [] }, { characters: [{ uid: "800000003" }] }] },
		scalar: 5 as any
	};
	const put = db.driver.database.prepare("INSERT INTO json VALUES(?,?)");
	for (const [id, value] of Object.entries(rows)) put.run(id, JSON.stringify(value));
	const expected = getBoundUserIds(Object.entries(rows).map(([id, value]) => ({ id, value }))).sort();
	expect(expected).toEqual(["canonical", "legacy", "mixed"]);
	expect(listBoundUserIdsLight(db)!.sort()).toEqual(expected);
});

test("returns null (caller falls back to database.all) without a usable sqlite handle", () => {
	expect(listBoundUserIdsLight({})).toBeNull();
	expect(listBoundUserIdsLight({ driver: { database: { prepare() { throw new Error("x"); } } }, tableName: "json" })).toBeNull();
	expect(listBoundUserIdsLight({ driver: { database: { prepare() { return { all: () => [] }; } } }, tableName: "bad name;" })).toBeNull();
});

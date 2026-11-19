import { MimoStore, defaultMimoConfig } from "../src/utilities/mimo/store";

function sqlite() {
  try { const SQLite = require("better-sqlite3"); return new SQLite(":memory:"); }
  catch {
    const { DatabaseSync } = require("node:sqlite"); const sql: any = new DatabaseSync(":memory:");
    sql.transaction = (fn: any) => () => { sql.exec("BEGIN IMMEDIATE"); try { const v = fn(); sql.exec("COMMIT"); return v; } catch (e) { sql.exec("ROLLBACK"); throw e; } };
    return sql;
  }
}

test("dueConfigs returns only enabled+due configs and ones with undelivered results", () => {
  const store = new MimoStore(sqlite());
  const put = (ltuid: string, enabled: boolean, nextAt: number) =>
    store.putConfig({ ...defaultMimoConfig("o" + ltuid, ltuid, "800" + ltuid), enabled, nextAt });
  put("1", true, 100);   // due
  put("2", true, 9000);  // enabled, not yet due
  put("3", false, 100);  // due time passed but disabled
  put("4", false, 9000); // idle, but has an undelivered result
  put("5", true, 100);   // due, results all delivered
  const c4 = store.get("4")!;
  store.result(c4, { accounts: [] } as any);
  const c5 = store.get("5")!;
  store.delivered(store.result(c5, { accounts: [] } as any));
  expect(store.dueConfigs(1000).map(c => c.ltuid).sort()).toEqual(["1", "4", "5"]);
});

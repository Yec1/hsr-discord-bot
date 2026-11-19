import { RedeemEngine } from "../src/utilities/core/redeemEngine";

function setup(codes = ["A"]) {
  let sql: any;
  try { const SQLite = require("better-sqlite3"); sql = new SQLite(":memory:"); }
  catch {
    const { DatabaseSync } = require("node:sqlite"); sql = new DatabaseSync(":memory:");
    sql.transaction = (fn: any) => () => { sql.exec("BEGIN IMMEDIATE"); try { const value = fn(); sql.exec("COMMIT"); return value; } catch (e) { sql.exec("ROLLBACK"); throw e; } };
  }
  const values: any = { autoRedeem: { user: { channelId: "channel" } } };
  const db: any = {
    driver: { database: sql },
    get: jest.fn(async (key: string) => key === "autoRedeem.user" ? values.autoRedeem.user : key === "autoRedeem" ? structuredClone(values.autoRedeem) : values[key]),
    values,
  };
  const adapter: any = {
    db, codes: jest.fn(async () => codes.map(code => ({ code }))),
    accounts: jest.fn(async () => [{ uid: "80001", cookie: "test-cookie" }]),
    exchange: jest.fn(async () => ({ retcode: 0 })),
    prepare: jest.fn(async () => ({ uid: "80001", cookie: "test-cookie" })),
    authRecovered: jest.fn(async () => false), notify: jest.fn(async () => "sent"), log: jest.fn(),
  };
  return { db, adapter, engine: new RedeemEngine(adapter) };
}
const blobReads = (db: any) => db.get.mock.calls.filter((c: any[]) => c[0] === "autoRedeem").length;

describe("redeem engine config cache and idle pump", () => {
  const engines: RedeemEngine[] = [];
  beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(1000000); });
  afterEach(() => { for (const e of engines) e.stop(); engines.length = 0; jest.useRealTimers(); });
  const track = (s: ReturnType<typeof setup>) => { engines.push(s.engine); return s; };

  test("non-discovery ticks reuse parsed configs for 60s, then re-read", async () => {
    const { engine, db } = track(setup());
    await engine.tick(false);
    await engine.tick(false);
    expect(blobReads(db)).toBe(1);
    jest.setSystemTime(1000000 + 30000);
    await engine.tick(false);
    expect(blobReads(db)).toBe(1);
    jest.setSystemTime(1000000 + 61000);
    await engine.tick(false);
    expect(blobReads(db)).toBe(2);
  });

  test("discovery tick and invalidateConfigs() force a fresh read", async () => {
    const { engine, db } = track(setup());
    await engine.tick(false);
    await engine.tick(true);
    expect(blobReads(db)).toBe(2);
    engine.invalidateConfigs();
    await engine.tick(false);
    expect(blobReads(db)).toBe(3);
  });

  test("an owner found disabled during an attempt invalidates the cache", async () => {
    const { engine, db, adapter } = track(setup());
    await engine.tick(true);
    await jest.advanceTimersByTimeAsync(5000);
    expect(adapter.exchange).toHaveBeenCalledTimes(1);
    const before = blobReads(db);
    delete db.values.autoRedeem.user;
    engine.store.seed("80001", "user", [{ code: "B" }]);
    await jest.advanceTimersByTimeAsync(20000);
    await engine.tick(false);
    expect(blobReads(db)).toBeGreaterThan(before);
  });

  test("queue summary is logged only when it changes", async () => {
    const { engine, adapter } = track(setup());
    const count = () => adapter.log.mock.calls.filter((c: any[]) => String(c[0]).startsWith("兌換佇列")).length;
    await engine.tick(false);
    const first = count();
    await engine.tick(false);
    await engine.tick(false);
    expect(count()).toBe(first);
  });

  test("idle pump skips SQL, rechecks within 15s, and wakes on a new enqueue", async () => {
    const { engine, adapter } = track(setup(["A"]));
    await engine.tick(true);
    await jest.advanceTimersByTimeAsync(40000); // redeem and notify finished; queue is idle
    expect(adapter.notify).toHaveBeenCalledTimes(1);
    const due = jest.spyOn(engine.store, "due");
    await jest.advanceTimersByTimeAsync(10000);
    expect(due.mock.calls.length).toBeLessThanOrEqual(1);
    due.mockClear();
    await jest.advanceTimersByTimeAsync(30000);
    expect(due.mock.calls.length).toBeGreaterThanOrEqual(2); // still re-checks periodically
    expect(due.mock.calls.length).toBeLessThanOrEqual(4);
    // A row written by someone else is picked up by the periodic recheck.
    engine.store.seed("80001", "user", [{ code: "Z" }]);
    await jest.advanceTimersByTimeAsync(16000);
    expect(adapter.exchange.mock.calls.some((c: any[]) => c[1].code === "Z")).toBe(true);
  });
});

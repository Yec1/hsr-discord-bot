import { RedeemPacer, accountPacer, REDEEM_COOLDOWN_MS } from "../src/utilities/hsr/redeemPacing";
import { redeemStore, reserveRedeemSlot } from "../src/utilities/core/redeemEngine";

// Virtual clock: sleep advances time instantly.
function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, sleep: async (ms: number) => { t += ms; }, advance: (ms: number) => { t += ms; } };
}

// HoYoverse rule measured in production: a counted attempt within the window after
// the previous counted attempt gets -2016; -2016 and auth replies start no window.
function server(c: ReturnType<typeof clock>, windowMs = 4500, latency = 300, outcome = (_: string) => 0) {
  let last = -Infinity;
  const sent: number[] = [];
  const exchange = async (code: string) => {
    c.advance(latency / 2);
    sent.push(c.now());
    let retcode: number;
    if (c.now() - last < windowMs) retcode = -2016;
    else { retcode = outcome(code); if (![-100, -1071].includes(retcode)) last = c.now(); }
    c.advance(latency / 2);
    return { retcode, message: "" };
  };
  return { exchange, sent };
}

describe("redeem pacer", () => {
  test("ten codes in a row: no cooldown failures, about one window apart", async () => {
    const c = clock();
    const s = server(c);
    const pacer = new RedeemPacer({ now: c.now, sleep: c.sleep });
    const replies = [];
    for (let i = 0; i < 10; i++) replies.push(await pacer.run(() => s.exchange(`C${i}`)));
    expect(replies.every(r => r.retcode === 0)).toBe(true);
    expect(s.sent).toHaveLength(10);
    for (let i = 1; i < s.sent.length; i++) expect(s.sent[i]! - s.sent[i - 1]!).toBeGreaterThanOrEqual(REDEEM_COOLDOWN_MS);
    expect(s.sent[9]! - s.sent[0]!).toBeLessThan(10 * (REDEEM_COOLDOWN_MS + 300));
  });

  test("-2016 is retried with the same code and only the final reply is returned", async () => {
    const c = clock();
    const s = server(c, 8000); // window longer than our gap: forces one retry
    const pacer = new RedeemPacer({ now: c.now, sleep: c.sleep });
    await pacer.run(() => s.exchange("A"));
    const second = await pacer.run(() => s.exchange("B"));
    expect(second.retcode).toBe(0);
    expect(s.sent).toHaveLength(3);
  });

  test("retries are capped", async () => {
    const c = clock();
    const pacer = new RedeemPacer({ now: c.now, sleep: c.sleep });
    const send = jest.fn(async () => ({ retcode: -2016 }));
    expect((await pacer.run(send)).retcode).toBe(-2016);
    expect(send).toHaveBeenCalledTimes(3);
  });

  test("auth failures do not wait for a cooldown", async () => {
    const c = clock();
    const s = server(c, 4500, 300, () => -1071);
    const pacer = new RedeemPacer({ now: c.now, sleep: c.sleep });
    const start = c.now();
    for (let i = 0; i < 5; i++) await pacer.run(() => s.exchange(`C${i}`));
    expect(c.now() - start).toBeLessThan(5 * 300 + 1);
  });

  test("a thrown request still counts as an attempt", async () => {
    const c = clock();
    const pacer = new RedeemPacer({ now: c.now, sleep: c.sleep });
    await expect(pacer.run(async () => { throw new Error("net"); })).rejects.toThrow("net");
    const t = c.now();
    await pacer.run(async () => ({ retcode: 0 }));
    expect(c.now() - t).toBe(REDEEM_COOLDOWN_MS);
  });

  test("shares the window with the auto-redeem engine through auto_redeem_accounts", async () => {
    let sql: any;
    try { const SQLite = require("better-sqlite3"); sql = new SQLite(":memory:"); }
    catch {
      const { DatabaseSync } = require("node:sqlite"); sql = new DatabaseSync(":memory:");
      sql.transaction = (fn: any) => () => { sql.exec("BEGIN IMMEDIATE"); try { const v = fn(); sql.exec("COMMIT"); return v; } catch (e) { sql.exec("ROLLBACK"); throw e; } };
    }
    const db = { driver: { database: sql } };
    const c = clock(Date.now());
    const pacer = accountPacer(db, "80001", { now: c.now, sleep: c.sleep });
    await pacer.run(async () => ({ retcode: 0 }));
    // The engine must not fire inside our window...
    expect(reserveRedeemSlot(redeemStore(db), "80001", c.now())).toBe(false);
    // ...and we wait for a window the engine reserved.
    redeemStore(db).cooldown("80002", c.now() + 7000);
    const other = accountPacer(db, "80002", { now: c.now, sleep: c.sleep });
    const t = c.now();
    await other.run(async () => ({ retcode: 0 }));
    expect(c.now() - t).toBe(7000);
    // An engine retry backoff hours ahead is not a cooldown: never wait for it.
    redeemStore(db).cooldown("80003", c.now() + 6 * 3600000);
    const backedOff = accountPacer(db, "80003", { now: c.now, sleep: c.sleep });
    const t2 = c.now();
    await backedOff.run(async () => ({ retcode: 0 }));
    await backedOff.run(async () => ({ retcode: 0 }));
    expect(c.now() - t2).toBe(REDEEM_COOLDOWN_MS);
  });
});

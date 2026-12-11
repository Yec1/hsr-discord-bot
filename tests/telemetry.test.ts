import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { TelemetryStore, taipeiDay } from "../src/telemetry.js";

// Snapshot thinning: rows older than 7 days are cut to one per hour, and every reader lookup
// ("latest row at or before an hour boundary") must return the same row as before.
const DAY = 86400000, HOUR = 3600000;

describe("telemetry snapshot thinning", () => {
  it("cleanup keeps every hour-boundary lookup and daily metric unchanged", () => {
    const dir = mkdtempSync(join(tmpdir(), "bot-telemetry-thin-"));
    const now = taipeiDay(1800000000000) + 5 * HOUR + 1234;
    const start = now - 20 * DAY;
    const db = new TelemetryStore(join(dir, "t.sqlite"), start);
    try {
      const top = Array.from({ length: 20 }, (_, i) => ({ id: String(1e17 + i), name: "伺服器名稱 server " + i, members: 1000 - i }));
      const insert = db.db.prepare("INSERT INTO snapshots VALUES(?,?,?,?,?)");
      db.db.transaction(() => {
        let t = start;
        for (let i = 0; t < now; i++) {
          insert.run(t, 100 + (i % 7), 5000 + i, JSON.stringify(top.map(g => ({ ...g, members: g.members + (i >> 10) }))), "session-" + (i >> 12));
          t += 60000 + (i % 5) * 37; // a minute plus jitter, never hour-aligned on its own
          if (i === 5000) t += 3 * HOUR; // an outage: lookups inside it must still see the pre-outage row
        }
        db.db.prepare("INSERT OR REPLACE INTO snapshots VALUES(?,?,?,?,?)").run(taipeiDay(now) - 12 * DAY + 3 * HOUR, 1, 2, "[]", "exact-hour");
      })();
      db.begin("x", "u", "g", "cmd", now - DAY / 2);
      const lookup = db.db.prepare("SELECT * FROM snapshots WHERE time<=? ORDER BY time DESC LIMIT 1");
      const hours: number[] = [];
      for (let t = Math.floor(start / HOUR) * HOUR; t <= now; t += HOUR) hours.push(t);
      const before = hours.map(t => lookup.get(t));
      const midnights = hours.filter(t => taipeiDay(t) === t && t > start + DAY);
      const reports = midnights.map(t => db.metrics(t));
      const count = (sql: string, ...args: number[]) => (db.db.prepare(sql).get(...args) as { n: number }).n;
      const recentBefore = count("SELECT count(*) n FROM snapshots WHERE time>?", now - 7 * DAY);
      const totalBefore = count("SELECT count(*) n FROM snapshots");
      db.db.pragma("wal_checkpoint(TRUNCATE)");
      const pagesBefore = db.db.pragma("page_count", { simple: true }) as number;

      db.cleanup(now);

      expect(hours.map(t => lookup.get(t))).toEqual(before);
      expect(midnights.map(t => db.metrics(t))).toEqual(reports);
      expect(count("SELECT count(*) n FROM snapshots WHERE time>?", now - 7 * DAY)).toBe(recentBefore);
      const old = db.db.prepare("SELECT (time+3599999)/3600000 b, count(*) n FROM snapshots WHERE time<=? GROUP BY b HAVING n>1").all(Math.floor((now - 7 * DAY) / HOUR) * HOUR);
      expect(old).toHaveLength(0);
      expect(count("SELECT count(*) n FROM snapshots")).toBeLessThan(totalBefore / 2);
      expect(db.thinSnapshots(now)).toBe(0);
      // Freed pages are reused: a day of new minute rows does not grow the file.
      expect(db.db.pragma("freelist_count", { simple: true }) as number).toBeGreaterThan(pagesBefore / 2);
      const last = db.db.prepare("SELECT * FROM snapshots ORDER BY time DESC LIMIT 1").get() as any;
      db.db.transaction(() => { for (let i = 1; i <= 1440; i++) db.snapshot({ ...last, top: JSON.parse(last.top), time: last.time + i * 60000 }, []); })();
      db.db.pragma("wal_checkpoint(TRUNCATE)");
      expect(db.db.pragma("page_count", { simple: true })).toBe(pagesBefore);
      db.db.exec("VACUUM"); // what the one-off compaction script does once
      expect(db.db.pragma("page_count", { simple: true }) as number).toBeLessThan(pagesBefore / 2);
      expect(db.db.pragma("integrity_check", { simple: true })).toBe("ok");
      // 90-day retention still applies on top of thinning.
      db.cleanup(now + 95 * DAY);
      expect(count("SELECT count(*) n FROM snapshots")).toBe(0);
    } finally {
      db.db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// Guild list writes: snapshot() must leave the guilds table exactly as the old "clear all, re-mark current"
// did (guildEvent() and cleanup() read it), while writing only rows that change.
describe("telemetry guild writes", () => {
  it("matches the old full rewrite and writes no guilds pages when the list is unchanged", () => {
    const dir = mkdtempSync(join(tmpdir(), "bot-telemetry-guilds-"));
    const store = new TelemetryStore(join(dir, "new.sqlite"), 0);
    const ref = new Database(join(dir, "ref.sqlite"));
    try {
      ref.exec("CREATE TABLE guilds (id TEXT PRIMARY KEY, present INTEGER NOT NULL); CREATE TABLE guild_events (time INTEGER NOT NULL, joined INTEGER NOT NULL);");
      const refSnapshot = (ids: string[]) => ref.transaction(() => {
        ref.prepare("UPDATE guilds SET present=0").run();
        const insert = ref.prepare("INSERT INTO guilds VALUES(?,1) ON CONFLICT(id) DO UPDATE SET present=1");
        for (const id of ids) insert.run(id);
      })();
      const refEvent = (id: string, joined: boolean, now: number) => ref.transaction(() => {
        const previous = ref.prepare("SELECT present FROM guilds WHERE id=?").get(id) as { present: number } | undefined;
        if (previous?.present === Number(joined) || (!previous && !joined)) return;
        ref.prepare("INSERT INTO guilds VALUES(?,?) ON CONFLICT(id) DO UPDATE SET present=excluded.present").run(id, Number(joined));
        ref.prepare("INSERT INTO guild_events VALUES(?,?)").run(now, Number(joined));
      })();
      const state = (d: any) => JSON.stringify([d.prepare("SELECT id,present FROM guilds ORDER BY id").all(), d.prepare("SELECT time,joined FROM guild_events ORDER BY rowid").all()]);
      let seed = 11; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; // mulberry32
      const pool = Array.from({ length: 400 }, (_, i) => String(100000000000 + i * 7919) + "1234567");
      let current = pool.filter(() => rnd() < 0.6);
      for (let step = 1; step <= 400; step++) {
        const r = rnd();
        if (r < 0.55) {
          if (rnd() < 0.5) current = current.filter(() => rnd() > 0.02).concat(pool.filter(() => rnd() < 0.01));
          const ids = step % 50 === 0 ? [] : step % 7 === 0 ? [...current, ...current.slice(0, 5)] : current; // empty list, duplicates
          store.snapshot({ time: step * 60000, servers: ids.length, users: 1, top: [], session: "s" }, ids);
          refSnapshot(ids);
        } else if (r < 0.95) {
          const id = pool[Math.floor(rnd() * pool.length)]!, joined = rnd() < 0.5;
          store.guildEvent(id, joined, step); refEvent(id, joined, step);
        } else {
          store.cleanup(step * 60000); ref.prepare("DELETE FROM guilds WHERE present=0").run();
        }
        expect(state(store.db)).toBe(state(ref));
      }
      // An unchanged guild list writes no guilds page: only the snapshot row's pages reach the WAL.
      store.db.pragma("wal_autocheckpoint = 0");
      const big = Array.from({ length: 3000 }, (_, i) => String(110000000000 + i * 104729) + "7654321");
      store.snapshot({ time: 1e9, servers: 3000, users: 1, top: [], session: "s" }, big);
      const guildPages = new Set((store.db.prepare("SELECT pageno FROM dbstat WHERE name IN ('guilds','sqlite_autoindex_guilds_1')").all() as { pageno: number }[]).map((r) => r.pageno));
      const written = (tick: number, ids: string[]) => { // guild pages among the WAL frames of one snapshot
        store.db.pragma("wal_checkpoint(TRUNCATE)");
        store.snapshot({ time: 1e9 + tick * 60000, servers: ids.length, users: 1, top: [], session: "s" }, ids);
        const wal = readFileSync(join(dir, "new.sqlite-wal"));
        let n = 0;
        for (let o = 32; o + 4120 <= wal.length; o += 4120) if (guildPages.has(wal.readUInt32BE(o))) n++;
        return n;
      };
      const same = written(1, big), changed = written(2, [...big.slice(1), "1999999999999999999"]);
      expect(guildPages.size).toBeGreaterThan(15);
      expect(same).toBe(0);
      expect(changed).toBeLessThanOrEqual(6);
    } finally {
      store.db.close(); ref.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

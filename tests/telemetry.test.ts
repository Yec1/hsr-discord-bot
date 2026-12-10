import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
// Usage: node tests/telemetry.light.smoke.mjs dist/telemetry.js
const { TelemetryStore, combineSnapshots } = await import(pathToFileURL(resolve(process.argv[2])).href);
const dir = mkdtempSync(join(tmpdir(), 'bot-telemetry-light-'));
const db = new TelemetryStore(join(dir, 't.sqlite'), 0);
try {
  const guilds = Array.from({ length: 50 }, (_, i) => ({ id: String(i).padStart(3, '0'), name: 'g' + i, members: (i * 7) % 31 + 1 }));
  const clusterA = guilds.filter((_, i) => i % 2 === 0), clusterB = guilds.filter((_, i) => i % 2 === 1);
  const full = [{ ready: true, session: 'a', shards: [0], guilds: clusterA }, { ready: true, session: 'b', shards: [1], guilds: clusterB }];
  const light = (list, session, shards) => ({ ready: true, session, shards, servers: list.length, users: list.reduce((n, g) => n + g.members, 0),
    top: [...list].sort((a, b) => b.members - a.members || a.id.localeCompare(b.id)).slice(0, 20) });
  const lightRows = [light(clusterA, 'a', [0]), light(clusterB, 'b', [1])];
  const expected = combineSnapshots(full, 2, 2);
  const actual = combineSnapshots(lightRows, 2, 2);
  assert.deepEqual(actual, expected); // identical servers, users, top-20 and session
  assert.equal(combineSnapshots([lightRows[0], { ...lightRows[1], users: -1 }], 2, 2), null);
  assert.equal(combineSnapshots([lightRows[0]], 2, 2), null);
  // Light snapshot must not touch the guilds table; guild events keep it current.
  db.snapshot({ ...expected, time: 1000 }, guilds.map(g => g.id));
  db.guildEvent('new', true, 1500);
  db.snapshot({ ...actual, time: 61000 });
  const present = db.db.prepare('SELECT count(*) n FROM guilds WHERE present=1').get().n;
  assert.equal(present, 51);
  db.snapshot({ ...expected, time: 21700000 }, guilds.map(g => g.id)); // reconciliation drops the guild that left unnoticed
  assert.equal(db.db.prepare('SELECT count(*) n FROM guilds WHERE present=1').get().n, 50);
  console.log('PASS telemetry light: counts-only totals equal full totals; guilds table only reconciled with ids');
} finally { db.db.close(); rmSync(dir, { recursive: true, force: true }); }

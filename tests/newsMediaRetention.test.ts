import {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { NewsMediaCache, type NewsMedia } from "../src/utilities/news/media.js";
import { sweepNewsMedia } from "../src/utilities/news/mediaRetention.js";
import {
  messageRequest,
  type NewsMessageDocument,
} from "../src/utilities/news/messages.js";

const DAY = 86_400_000;
let directory: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "news-retention-"));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

const hex = (c: string, n: number) => c.repeat(n);
/** A cache entry: manifest + one data file, with the given ages in days. */
const entry = (
  c: string,
  manifestDays: number,
  dataDays: number,
  bytes = 10,
) => {
  const now = Date.now();
  const manifest = join(directory, `${hex(c, 64)}-v2-equal.json`);
  const data = join(
    directory,
    `${hex(c, 16)}-${hex("0", 20)}-v2-equal-original.jpg`,
  );
  writeFileSync(manifest, "[]");
  writeFileSync(data, Buffer.alloc(bytes));
  const at = (days: number) => new Date(now - days * DAY);
  utimesSync(manifest, at(manifestDays), at(manifestDays));
  utimesSync(data, at(dataDays), at(dataDays));
  return { manifest, data };
};

test("age rule keys on the newest file of an entry; stale tmp goes, foreign files stay", async () => {
  const old = entry("a", 20, 20);
  const reused = entry("b", 1, 60); // manifest touched by a recent cache hit
  const staleTmp = join(directory, `${hex("c", 64)}-v2-equal.json.1.ab.tmp`);
  const freshTmp = join(directory, `${hex("d", 64)}-v2-equal.json.2.cd.tmp`);
  const foreign = join(directory, "README.txt");
  for (const f of [staleTmp, freshTmp, foreign]) writeFileSync(f, "x");
  utimesSync(
    staleTmp,
    new Date(Date.now() - 2 * 3_600_000),
    new Date(Date.now() - 2 * 3_600_000),
  );
  utimesSync(
    foreign,
    new Date(Date.now() - 400 * DAY),
    new Date(Date.now() - 400 * DAY),
  );

  const dry = await sweepNewsMedia(directory, { dryRun: true });
  expect(dry.deleted.map((f) => f.reason).sort()).toEqual([
    "age",
    "age",
    "tmp",
  ]);
  expect(readdirSync(directory)).toHaveLength(7);

  const result = await sweepNewsMedia(directory);
  expect(result.deleted).toHaveLength(3);
  for (const f of [old.manifest, old.data, staleTmp])
    expect(existsSync(f)).toBe(false);
  for (const f of [reused.manifest, reused.data, freshTmp, foreign])
    expect(existsSync(f)).toBe(true);
});

test("size cap evicts least recently used first and spares the last 24 hours", async () => {
  const older = entry("a", 3, 3, 1000);
  const old = entry("b", 2, 2, 1000);
  const fresh = entry("c", 0.1, 0.1, 1000);
  const result = await sweepNewsMedia(directory, { maxBytes: 2100 });
  expect(existsSync(older.data)).toBe(false);
  expect(existsSync(old.data)).toBe(true);
  expect(existsSync(fresh.data)).toBe(true);
  expect(result.deleted.every((f) => f.reason === "size")).toBe(true);
  // Even a tiny cap never removes media used within the grace period.
  await sweepNewsMedia(directory, { maxBytes: 0 });
  expect(existsSync(old.data)).toBe(false);
  expect(existsSync(fresh.data)).toBe(true);
});

test("evicted attachments are rebuilt from the original URL with the same stored path", async () => {
  const canvas = createCanvas(100, 800),
    ctx = canvas.getContext("2d");
  ctx.fillStyle = "#0a0";
  ctx.fillRect(0, 0, 100, 800);
  const download = jest.fn(async () => canvas.toBuffer("image/png"));
  const cache = new NewsMediaCache(directory, download);
  const media: NewsMedia[] = await cache.prepare({
    type: "image",
    url: "https://upload-os-bbs.hoyolab.com/tall.png",
    identity: "tall",
    width: 100,
    height: 800,
  });
  expect(media.length).toBeGreaterThan(1);
  const doc: NewsMessageDocument = {
    version: "v",
    layout: "paged-v1",
    locale: "tw",
    event: {
      id: "post:hsr:tw:1",
      game: "hsr",
      kind: "article",
      source: "hoyolab",
      locale: "tw",
      categories: ["other"],
      publishedAt: 1,
      title: "Activity",
      summary: "",
      image: null,
      url: "https://www.hoyolab.com/article/1",
      version: null,
    },
    parts: [
      {
        blocks: [
          { type: "gallery", media, runId: "slice:tall", intent: "slice" },
        ],
      },
    ],
  };
  const before = await messageRequest(doc, 0);
  // Everything is older than the cap allows: the whole entry goes.
  await sweepNewsMedia(directory, { now: Date.now() + 30 * DAY });
  expect(readdirSync(directory)).toEqual([]);
  const after = await messageRequest(doc, 0);
  expect(download).toHaveBeenCalledTimes(2);
  expect(after.files.map((f) => f.name)).toEqual(
    before.files.map((f) => f.name),
  );
  expect(after.files.map((f) => f.data.length)).toEqual(
    before.files.map((f) => f.data.length),
  );
  for (const m of media) expect(existsSync(m.file!)).toBe(true);
});

test("a cache hit checks files without reading them and refreshes the entry's last use", async () => {
  const download = jest.fn(async () => Buffer.from("GIF89a-animated"));
  const block = {
    type: "image" as const,
    url: "https://upload-os-bbs.hoyolab.com/a.gif",
    identity: "a",
    width: 10,
    height: 10,
  };
  const [first] = await new NewsMediaCache(directory, download).prepare(block);
  const manifest = readdirSync(directory).find((n) => n.endsWith(".json"))!;
  const old = new Date(Date.now() - 20 * DAY);
  utimesSync(join(directory, manifest), old, old);
  utimesSync(first!.file!, old, old);
  expect(await new NewsMediaCache(directory, download).prepare(block)).toEqual([
    first,
  ]);
  expect(download).toHaveBeenCalledTimes(1);
  await new Promise((r) => setTimeout(r, 50)); // touch is fire-and-forget
  const result = await sweepNewsMedia(directory);
  expect(result.deleted).toEqual([]);
});

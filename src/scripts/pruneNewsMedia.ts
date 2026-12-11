/**
 * One-off / manual cleanup of data/news-media with the same rule the bot applies on its own.
 * Dry run by default: prints what it would delete and the totals.
 *   node dist/scripts/pruneNewsMedia.js [--dir data/news-media] [--max-age-days 14] [--max-mb 300] [--list] [--apply]
 * Evicted media is rebuilt from its original URL if an old message needs it again.
 */
import { resolve } from "node:path";
import {
  NEWS_MEDIA_MAX_AGE_MS,
  NEWS_MEDIA_MAX_BYTES,
  sweepNewsMedia,
} from "../utilities/news/mediaRetention.js";

const args = process.argv.slice(2);
const value = (flag: string) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const number = (flag: string, fallback: number) => {
  const raw = value(flag);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`invalid ${flag}: ${raw}`);
  return n;
};
const directory = resolve(value("--dir") ?? "data/news-media");
const apply = args.includes("--apply");
const maxAgeMs =
  number("--max-age-days", NEWS_MEDIA_MAX_AGE_MS / 86_400_000) * 86_400_000;
const maxBytes = number("--max-mb", NEWS_MEDIA_MAX_BYTES / 1048576) * 1048576;
const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
const now = Date.now();

const result = await sweepNewsMedia(directory, {
  maxAgeMs,
  maxBytes,
  now,
  dryRun: !apply,
});
if (args.includes("--list"))
  for (const f of result.deleted)
    console.log(
      `${apply ? "deleted" : "would delete"}\t${f.reason}\t${mb(f.bytes)}\t${((now - f.usedMs) / 86_400_000).toFixed(1)}d\t${f.name}`,
    );
const by = (reason: string) =>
  result.deleted.filter((f) => f.reason === reason);
console.log(
  [
    `${apply ? "APPLIED" : "DRY RUN (nothing deleted; pass --apply to delete)"}: ${directory}`,
    `rule: last use older than ${maxAgeMs / 86_400_000} d, then oldest first until <= ${mb(maxBytes)} (media used in the last 24 h is never size-evicted)`,
    `before: ${result.files} files, ${mb(result.bytes)}`,
    `${apply ? "deleted" : "would delete"}: ${result.deleted.length} files, ${mb(result.deletedBytes)} (age ${by("age").length} files ${mb(by("age").reduce((n, f) => n + f.bytes, 0))}, size cap ${by("size").length} files ${mb(by("size").reduce((n, f) => n + f.bytes, 0))}, stale tmp ${by("tmp").length})`,
    `after: ${result.files - result.deleted.length} files, ${mb(result.bytes - result.deletedBytes)}`,
  ].join("\n"),
);

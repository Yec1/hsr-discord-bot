import { lstat, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";

/**
 * Retention for data/news-media. Files are grouped by the first 16 hex chars of the
 * URL hash (manifest `<urlHash64>-<version>.json`, data `<urlHash16>-<contentHash20>-<version>-<suffix>`).
 * A group's last use is its newest file use: cache hits touch the manifest's mtime and
 * attachment reads touch the data file. A data file's atime also counts (older builds read
 * the files on every cache hit; manifests are left out because tools read them). Evicted media is rebuilt from its original URL on demand
 * (see `readNewsMedia`), so retention never breaks stored documents.
 * Only `stat` is used on data files: no content reads.
 */
export const NEWS_MEDIA_MAX_AGE_MS = 14 * 86_400_000;
export const NEWS_MEDIA_MAX_BYTES = 300 * 1024 * 1024;
/** Never size-evict media used this recently: a fan-out may still be sending it. */
export const NEWS_MEDIA_GRACE_MS = 86_400_000;
const TMP_MAX_AGE_MS = 3_600_000;
const GROUPED = /^([0-9a-f]{16})[0-9a-f]*-/;
const used = (name: string, s: { mtimeMs: number; atimeMs: number }) =>
  /\.(json|tmp)$/.test(name) ? s.mtimeMs : Math.max(s.mtimeMs, s.atimeMs);

export interface RetentionOptions {
  maxAgeMs?: number;
  maxBytes?: number;
  graceMs?: number;
  now?: number;
  dryRun?: boolean;
}
export interface RetentionFile {
  name: string;
  bytes: number;
  /** Last use: mtime, or for data files the later of mtime and atime. */
  usedMs: number;
}
export interface RetentionResult {
  files: number;
  bytes: number;
  deleted: (RetentionFile & { reason: "age" | "size" | "tmp" })[];
  deletedBytes: number;
  keptFiles: number;
  keptBytes: number;
}

interface Group {
  key: string;
  files: RetentionFile[];
  bytes: number;
  lastUse: number;
}

export async function sweepNewsMedia(
  directory: string,
  {
    maxAgeMs = NEWS_MEDIA_MAX_AGE_MS,
    maxBytes = NEWS_MEDIA_MAX_BYTES,
    graceMs = NEWS_MEDIA_GRACE_MS,
    now = Date.now(),
    dryRun = false,
  }: RetentionOptions = {},
): Promise<RetentionResult> {
  let names: string[];
  try {
    names = await readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return {
        files: 0,
        bytes: 0,
        deleted: [],
        deletedBytes: 0,
        keptFiles: 0,
        keptBytes: 0,
      };
    throw error;
  }
  const groups = new Map<string, Group>();
  const result: RetentionResult = {
    files: 0,
    bytes: 0,
    deleted: [],
    deletedBytes: 0,
    keptFiles: 0,
    keptBytes: 0,
  };
  const remove = async (
    file: RetentionFile,
    reason: "age" | "size" | "tmp",
  ) => {
    if (!dryRun)
      try {
        await unlink(join(directory, file.name));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    result.deleted.push({ ...file, reason });
    result.deletedBytes += file.bytes;
  };
  for (const name of names) {
    let stats;
    try {
      stats = await lstat(join(directory, name));
    } catch {
      continue; // removed meanwhile
    }
    if (!stats.isFile()) continue;
    const file = { name, bytes: stats.size, usedMs: used(name, stats) };
    result.files++;
    result.bytes += file.bytes;
    if (name.endsWith(".tmp")) {
      if (file.usedMs < now - TMP_MAX_AGE_MS) await remove(file, "tmp");
      continue;
    }
    const key = GROUPED.exec(name)?.[1];
    if (!key) continue; // not ours: leave it alone
    const group = groups.get(key) ?? { key, files: [], bytes: 0, lastUse: 0 };
    group.files.push(file);
    group.bytes += file.bytes;
    group.lastUse = Math.max(group.lastUse, file.usedMs);
    groups.set(key, group);
  }
  // Manifest first: a concurrent cache lookup then rebuilds instead of trusting half-deleted files.
  const evict = async (group: Group, reason: "age" | "size") => {
    if (!dryRun) {
      // Skip if used since the scan.
      const touched = await Promise.all(
        group.files.map((f) =>
          lstat(join(directory, f.name)).then(
            (s) => used(f.name, s) > group.lastUse,
            () => false,
          ),
        ),
      );
      if (touched.some(Boolean)) return false;
    }
    const ordered = [...group.files].sort(
      (a, b) =>
        Number(b.name.endsWith(".json")) - Number(a.name.endsWith(".json")),
    );
    for (const file of ordered) await remove(file, reason);
    return true;
  };
  const kept: Group[] = [];
  for (const group of groups.values()) {
    if (group.lastUse < now - maxAgeMs && (await evict(group, "age"))) continue;
    kept.push(group);
  }
  let total = kept.reduce((n, g) => n + g.bytes, 0);
  kept.sort((a, b) => a.lastUse - b.lastUse);
  const survivors: Group[] = [];
  for (const group of kept) {
    if (
      total > maxBytes &&
      group.lastUse < now - graceMs &&
      (await evict(group, "size"))
    ) {
      total -= group.bytes;
      continue;
    }
    survivors.push(group);
  }
  result.keptFiles = survivors.reduce((n, g) => n + g.files.length, 0);
  result.keptBytes = survivors.reduce((n, g) => n + g.bytes, 0);
  return result;
}

/** Sweep at start and every few hours. Call from one process (cluster 0); extra callers are harmless. */
export function startNewsMediaRetention(
  directory: string,
  log: (value: string) => void = console.log,
  intervalMs = 6 * 3_600_000,
): () => void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const r = await sweepNewsMedia(directory);
      if (r.deleted.length)
        log(
          `[news] media retention deleted=${r.deleted.length} freedMB=${(r.deletedBytes / 1048576).toFixed(1)} keptMB=${(r.keptBytes / 1048576).toFixed(1)}`,
        );
    } catch (error) {
      log(`[news] media retention failed ${String(error)}`);
    } finally {
      running = false;
    }
  };
  const first = setTimeout(() => void run(), 60_000);
  const timer = setInterval(() => void run(), intervalMs);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

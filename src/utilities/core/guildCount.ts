import type { Client } from "discord.js";
import type { ClusterClient } from "discord-hybrid-sharding";

type Snapshot = { ready: boolean; count: number; shards: number[] };
type CountClient = Client & {
  globalGuildCount?: number;
  refreshGuildCount?: () => Promise<number | null>;
};

export function sumGuildCounts(rows: Snapshot[], clusters: number, shards: number): number | null {
  if (rows.length !== clusters || rows.some(row => !row.ready || !Number.isSafeInteger(row.count) || row.count < 0)) return null;
  const ids = rows.flatMap(row => row.shards);
  if (ids.length !== shards || new Set(ids).size !== shards || ids.some(id => !Number.isInteger(id) || id < 0 || id >= shards)) return null;
  return rows.reduce((total, row) => total + row.count, 0);
}

export async function requestGuildCount(client: CountClient, cluster: ClusterClient): Promise<number | null> {
  try {
    return await cluster.broadcastEval((c: any) => c.refreshGuildCount?.() ?? null, { cluster: 0, timeout: 15000 });
  } catch {
    return client.globalGuildCount ?? null;
  }
}

export function startGuildCountTracking(client: CountClient, cluster: ClusterClient): void {
  client.user?.setPresence({ activities: [{ name: "正在同步伺服器數量", type: 3 }], status: "online" });
  if (cluster.id !== 0 || client.refreshGuildCount) return;
  let pending: Promise<number | null> | undefined;
  client.refreshGuildCount = () => {
    if (pending) return pending;
    // Coalesce bursts of guild joins/leaves into one cross-cluster query.
    pending = new Promise<void>(resolve => setTimeout(resolve, 250)).then(async () => {
      const rows = await cluster.broadcastEval<Snapshot, null>((c: any) => ({
        ready: c.isReady() && [...c.ws.shards.values()].every((s: any) => s.status === 0),
        count: c.guilds.cache.size,
        shards: [...c.ws.shards.keys()] as number[],
      }), { context: null, timeout: 10000 });
      const count = sumGuildCounts(rows, cluster.count, cluster.info.TOTAL_SHARDS);
      if (count === null) {
        console.info(`[GuildCount] waiting clusters=${cluster.count} shards=${cluster.info.TOTAL_SHARDS} snapshots=${JSON.stringify(rows)}`);
        return client.globalGuildCount ?? null;
      }
      await cluster.broadcastEval((c: any, context: { count: number }) => {
        c.globalGuildCount = context.count;
        c.user?.setPresence({ activities: [{ name: `${context.count} 個伺服器`, type: 3 }], status: "online" });
      }, { context: { count }, timeout: 10000 });
      console.info(`[GuildCount] total=${count} clusters=${rows.length} shards=${cluster.info.TOTAL_SHARDS}`);
      return count;
    }).catch((error: unknown) => {
      console.warn(`[GuildCount] refresh failed: ${error instanceof Error ? error.message : "IPC failure"}`);
      return client.globalGuildCount ?? null;
    }).finally(() => { pending = undefined; });
    return pending;
  };
  const tick = async () => {
    await client.refreshGuildCount!();
    setTimeout(tick, client.globalGuildCount === undefined ? 15000 : 300000).unref();
  };
  void tick();
}

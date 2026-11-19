import { sumGuildCounts, requestGuildCount, startGuildCountTracking } from "../src/utilities/core/guildCount";

test("only publishes a complete, unique set of ready shards", () => {
  const rows = [{ ready: true, count: 12, shards: [0] }, { ready: true, count: 8, shards: [1] }];
  expect(sumGuildCounts(rows, 2, 2)).toBe(20);
  expect(sumGuildCounts(rows.slice(0, 1), 2, 2)).toBeNull();
  expect(sumGuildCounts([rows[0]!, { ...rows[1]!, ready: false }], 2, 2)).toBeNull();
  expect(sumGuildCounts([rows[0]!, rows[0]!], 2, 2)).toBeNull();
  expect(sumGuildCounts([{ ready: true, count: 0, shards: [0] }], 1, 1)).toBe(0);
});

test("failed refresh preserves the last full count", async () => {
  expect(await requestGuildCount({ globalGuildCount: 20 } as any, { broadcastEval: async () => { throw Error(); } } as any)).toBe(20);
});

test("leader coalesces refreshes and broadcasts the complete total", async () => {
  jest.useFakeTimers();
  const client: any = { user: { setPresence: jest.fn() } };
  const cluster: any = { id: 0, count: 2, info: { TOTAL_SHARDS: 2 }, broadcastEval: jest.fn()
    .mockResolvedValueOnce([{ ready: true, count: 12, shards: [0] }, { ready: true, count: 8, shards: [1] }])
    .mockResolvedValueOnce([]) };
  startGuildCountTracking(client, cluster);
  const first = client.refreshGuildCount();
  expect(client.refreshGuildCount()).toBe(first);
  await jest.advanceTimersByTimeAsync(250);
  expect(await first).toBe(20);
  expect(cluster.broadcastEval.mock.calls[1][1].context).toEqual({ count: 20 });
  jest.clearAllTimers();
  jest.useRealTimers();
});

const mockValues: Record<string, any> = {};
const mockDb = {
  get: jest.fn(async (key: string) => mockValues[key]),
  set: jest.fn(async (key: string, value: any) => { mockValues[key] = value; }),
  delete: jest.fn(async (key: string) => { delete mockValues[key]; }),
};
const mockRefresh = jest.fn();
let mockAccounts: any[] = [];
let mockAdapter: any;
jest.mock("../src/index.js", () => ({ database: mockDb, client: { db: mockDb, rest: { post: jest.fn() } } }));
jest.mock("../src/utilities/index.js", () => ({ getRedeemCodes: jest.fn(), autoRefreshCookie: mockRefresh, getUserLang: jest.fn(async () => "tw") }));
jest.mock("../src/utilities/accountStore.js", () => ({ getLegacyAccounts: jest.fn(async () => mockAccounts) }));
jest.mock("../src/utilities/core/i18n.js", () => ({ resolveBotLocale: jest.fn(() => "tw") }));
jest.mock("../src/utilities/canvas/redeemCard.js", () => ({ buildHSRRedeemCards: jest.fn(async () => [Buffer.from("image")]), getFirstHSRRedeemRewardIcon: jest.fn(), buildZZZRedeemCard: jest.fn(async () => Buffer.from("image")) }));
jest.mock("../src/utilities/core/logger.js", () => ({ __esModule: true, default: class { info() {} warn() {} error() {} } }));
jest.mock("../src/utilities/core/redeemEngine.js", () => ({
  ...jest.requireActual("../src/utilities/core/redeemEngine.js"),
  RedeemEngine: jest.fn().mockImplementation(adapter => { mockAdapter = adapter; return { tick: jest.fn() }; }),
}));
import autoRedeem from "../src/utilities/hsr/autoRedeem";
import { client } from "../src/index.js";
import { buildHSRRedeemCards } from "../src/utilities/canvas/redeemCard.js";
const uid = "800000001";
beforeEach(async () => {
  jest.clearAllMocks();
  for (const key of Object.keys(mockValues)) delete mockValues[key];
  mockValues[`${uid}.redeemStateMigrated`] = true;
  mockAccounts = [{ uid, cookie: "old", nickname: "Synthetic" }];
  await autoRedeem();
});
test("healthy redemption never reads or writes general auth keys", async () => {
  expect(await mockAdapter.prepare("owner", uid, false)).toEqual(mockAccounts[0]);
  const keys = [...mockDb.get.mock.calls, ...mockDb.set.mock.calls, ...mockDb.delete.mock.calls].map(call => call[0]);
  for (const field of ["cookieExpired", "needsCookieUpdate", "lastCookieRefreshAttempt"]) expect(keys).not.toContain(`${uid}.${field}`);
});
test("refresh uses redeem scope and reselects by UID after account order changes", async () => {
  mockValues[`${uid}.redeemInvalid`] = true;
  mockRefresh.mockImplementation(async () => {
    mockAccounts = [{ uid: "other", cookie: "other" }, { uid, cookie: "new" }];
    return { success: true };
  });
  expect(await mockAdapter.prepare("owner", uid, true)).toEqual({ uid, cookie: "new" });
  expect(mockRefresh).toHaveBeenCalledWith("owner", 0, "old", "redeem");
  expect(mockValues[`${uid}.redeemInvalid`]).toBeUndefined();
});
test("manual login requirement is retained and does not invoke refresh", async () => {
  mockValues[`${uid}.redeemInvalid`] = true;
  mockValues[`${uid}.redeemNeedsCookieUpdate`] = true;
  expect(await mockAdapter.prepare("owner", uid, false)).toBeNull();
  expect(mockRefresh).not.toHaveBeenCalled();
});
test("transient exchange failures do not clear auth-invalid evidence", async () => {
  mockValues[`${uid}.redeemInvalid`] = true;
  const original = global.fetch;
  global.fetch = jest.fn(async () => ({ status: 503, headers: new Headers(), json: async () => ({ retcode: -999 }) } as Response));
  try {
    await mockAdapter.exchange(mockAccounts[0], { code: "NEW" });
    expect(mockValues[`${uid}.redeemInvalid`]).toBe(true);
  } finally { global.fetch = original; }
});
describe("redeem notification delivery", () => {
  const post = client.rest.post as unknown as jest.Mock;
  const build = buildHSRRedeemCards as unknown as jest.Mock;
  const nonce = "a".repeat(24);
  const notify = () => mockAdapter.notify(
    "owner", { uid, nickname: "Synthetic" }, { channelId: "channel", tag: "true" },
    [{ code: "CODE", rewards: ["60 stellar jade", "one fuel"] }], nonce,
  );
  test("sends the rendered card once with the engine nonce and joined rewards", async () => {
    await expect(notify()).resolves.toBe("sent");
    expect(build.mock.calls[0][0].codes).toEqual([{ code: "CODE", status: "success", rewards: "60 stellar jade、one fuel" }]);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1].body).toMatchObject({ content: "<@owner>", nonce, enforce_nonce: true });
    expect(post.mock.calls[0][1].files).toHaveLength(1);
  });
  test("splits eleven pages into two messages with distinct valid nonces", async () => {
    build.mockResolvedValueOnce(Array.from({ length: 11 }, () => Buffer.from("page")));
    await notify();
    expect(post).toHaveBeenCalledTimes(2);
    const [first, second] = post.mock.calls.map(call => call[1]);
    expect(first.files).toHaveLength(10);
    expect(first.body.content).toBe("<@owner>");
    expect(second.files).toHaveLength(1);
    expect(second.body.content).toBeUndefined();
    expect(second.body.nonce).not.toBe(first.body.nonce);
    expect(second.body.nonce.length).toBeLessThanOrEqual(25);
  });
  test("a retry after a partial failure reuses the same nonces", async () => {
    build.mockResolvedValue(Array.from({ length: 11 }, () => Buffer.from("page")));
    post.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("503"));
    await expect(notify()).rejects.toThrow("503");
    post.mockResolvedValue({});
    await notify();
    const nonces = post.mock.calls.map(call => call[1].body.nonce);
    expect(nonces[2]).toBe(nonces[0]);
    expect(nonces[3]).toBe(nonces[1]);
    build.mockResolvedValue([Buffer.from("image")]);
  });
});

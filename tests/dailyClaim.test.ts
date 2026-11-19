import { claimDaily } from "@/utilities/hsr/dailyClaim.js";

test("claimDaily keeps identity and uses the confirmed post-claim day", async () => {
  const before = { today: "2026-09-22", total_sign_day: 0, is_sign: false };
  const after = { ...before, total_sign_day: 1, is_sign: true };
  const info = jest.fn().mockResolvedValue(before);
  const claim = jest.fn().mockResolvedValue({ code: 0, info: after });
  const rewards = jest.fn().mockResolvedValue({ month: 9, awards: [{ name: "Stellar Jade", cnt: 20 }] });
  const result = await claimDaily({ uid: 800000001, daily: { info, claim, rewards } });
  expect(result.info).toEqual(after);
  expect(result.res.code).toBe(0);
  expect(result.uid).toBe("800000001");
  expect(result.reward.month).toBe(9);
  expect(claim).toHaveBeenCalledTimes(1);
  expect(rewards).toHaveBeenCalledTimes(1);
});

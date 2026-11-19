import { resolveDailySignIn } from "../core/dailyRewards.js";
export type { DailyInfo, DailyRewards } from "../core/dailyRewards.js";

export async function claimDaily(client: {
  uid?: number | string | null;
  daily: Parameters<typeof resolveDailySignIn>[0];
}) {
  const result = await resolveDailySignIn(client.daily);
  return {
    ...result,
    res: { code: result.status === "success" ? 0 : -5003, info: result.info },
    uid: client.uid?.toString() || "",
  };
}

import { client, database as db } from "../../index.js";
import { getRedeemCodes, autoRefreshCookie, getUserLang } from "../index.js";
import { buildHSRRedeemCards } from "../canvas/redeemCard.js";
import { resolveBotLocale } from "../core/i18n.js";
import { Routes } from "discord.js";
import Logger from "../core/logger.js";
import { getLegacyAccounts } from "../accountStore.js";
import { migrateLegacyRedeemCookieState, getRedeemCookieState, setRedeemCookieInvalid,
  setRedeemRefreshAttempt, clearRedeemCookieState } from "../core/redeemCookieState.js";
import { RedeemEngine, exchangeCode, classifyRedeem, REDEEM_POLICY } from "../core/redeemEngine.js";

// Discord allows at most 10 attachments per message.
const MAX_FILES_PER_MESSAGE = 10;
let engine: RedeemEngine | undefined;
const refreshes = new Map<string, Promise<any>>();
async function refresh(owner: string, index: number, uid: string, cookie: string) {
  let work = refreshes.get(uid);
  if (!work) {
    work = autoRefreshCookie(owner, index, cookie, "redeem");
    refreshes.set(uid, work);
    void work.finally(() => refreshes.delete(uid)).catch(() => {});
  }
  // The existing refresh helper owns its network calls; do not let it occupy a
  // redeem worker indefinitely, or start a second refresh while it is still running.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<{ success: false }>(resolve => {
      timer = setTimeout(() => resolve({ success: false }), 30000);
    })]);
  } finally { if (timer) clearTimeout(timer); }
}
export default async function autoRedeem(discover = true) {
  
  if (!engine) {
    const logger = new Logger("自動兌換");
    const accounts = (owner: string) => getLegacyAccounts(db as any, owner);
    engine = new RedeemEngine({
      db, codes: getRedeemCodes, accounts,
      log: message => logger.info(message),
      authRecovered: async uid => {
        const state = await getRedeemCookieState(db, uid);
        return !state.invalid && !state.needsCookieUpdate;
      },
      prepare: async (owner, uid, force) => {
        const current = await accounts(owner);
        const index = current.findIndex(a => String(a?.uid) === uid);
        const account = current[index];
        if (!account?.cookie) return null;
        await migrateLegacyRedeemCookieState(db, uid);
        if (force) await setRedeemCookieInvalid(db, uid, true);
        const state = await getRedeemCookieState(db, uid);
        if (state.needsCookieUpdate) return null;
        if (state.invalid) {
          if (!force && state.lastRefreshAttempt && Date.now() - state.lastRefreshAttempt < REDEEM_POLICY.maxRetry) return null;
          await setRedeemRefreshAttempt(db, uid, Date.now());
          const result = await refresh(owner, index, uid, account.cookie);
          if (!result.success) return null;
          await clearRedeemCookieState(db, uid);
          return (await accounts(owner)).find(a => String(a?.uid) === uid) || null;
        }
        return account;
      },
      exchange: async (account, code) => {
        const uid = String(account.uid);
        const region = uid.startsWith("6") ? "prod_official_usa" : uid.startsWith("7") ? "prod_official_eur" : uid.startsWith("9") ? "prod_official_cht" : "prod_official_asia";
        const params = new URLSearchParams({ uid, region, lang: "zh-tw", cdkey: code.code, game_biz: "hkrpg_global", t: String(Date.now()) });
        const reply = await exchangeCode(`https://sg-hkrpg-api.hoyoverse.com/common/apicdkey/api/webExchangeCdkeyRisk?${params}`, {
          method: "POST", headers: { cookie: account.cookie, "x-rpc-signgame": "hkrpg", "x-rpc-app_id": "c9oqaq3s3gu8", "x-rpc-client_type": "4" },
        });
        if (classifyRedeem(reply) === "auth") await setRedeemCookieInvalid(db, uid, true);
        if (["success", "already"].includes(classifyRedeem(reply))) await clearRedeemCookieState(db, uid);
        return reply;
      },
      notify: async (owner, account, config, codes, nonce) => {
        if (config.notificationEnabled === false || !config.channelId) return "disabled";
        const tag = config.tag === true || config.tag === "true" ? `<@${owner}>` : undefined;
        const pages = await buildHSRRedeemCards({ uid: String(account.uid), nickname: account.nickname || String(account.uid),
          codes: codes.map(code => ({ code: code.code, status: "success" as const,
            ...(code.rewards ? { rewards: Array.isArray(code.rewards) ? code.rewards.join("、") : String(code.rewards) } : {}),
          })),
        }, resolveBotLocale(await getUserLang(owner)));
        try {
          // Each message needs its own stable nonce so a retry after a partial
          // failure deduplicates the messages that already went through.
          for (let start = 0; start < pages.length; start += MAX_FILES_PER_MESSAGE) {
            const part = start / MAX_FILES_PER_MESSAGE;
            await client.rest.post(Routes.channelMessages(config.channelId), {
              body: { content: part ? undefined : tag, nonce: part ? `${nonce.slice(0, 22)}-${part}` : nonce, enforce_nonce: true },
              files: pages.slice(start, start + MAX_FILES_PER_MESSAGE)
                .map((data, offset) => ({ data, name: `redeem-hsr-${start + offset + 1}.png` })),
            });
          }
          return "sent";
        } catch (error: any) {
          if ([10003, 50001, 50013].includes(Number(error?.code))) {
            await db.set(`autoRedeem.${owner}.notificationEnabled`, false);
            logger.warn(`UID ${account.uid} 通知目的地失效，自動兌換維持啟用`);
            return "disabled";
          }
          throw error;
        }
      },
    });
  }
  await engine.tick(discover);
}

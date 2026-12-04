import type { Client } from "discord.js";
import { Routes } from "discord.js";
import { createHash } from "node:crypto";
import { getHoyolabs, getLegacyAccounts } from "../accountStore.js";
import { autoRefreshCookie, getUserLang } from "../index.js";
import {
	classifyRedeem,
	exchangeCode,
	redeemStore,
	reserveRedeemSlot
} from "../core/redeemEngine.js";
import { classifyPermanentNotificationError } from "./notificationValidation.js";
import { buildMimoRedeemCards, redeemSummaryText } from "./card.js";
import { uiText } from "./presentation.js";
import { MimoApi } from "./api.js";
import { MimoStore, type MimoConfig } from "./store.js";
import { MimoEngine } from "./engine.js";
import { resolveHsrRegion } from "./region.js";
const stores = new WeakMap<object, MimoStore>(),
	engines = new WeakMap<object, MimoEngine>();
export function getMimoStore(db: any): MimoStore {
	let store = stores.get(db);
	if (!store) {
		store = new MimoStore(db.driver.database);
		stores.set(db, store);
	}
	return store;
}
export async function mimoAccount(db: any, c: MimoConfig) {
	const h = (await getHoyolabs(db, c.owner)).find(
		h => h.ltuid_v2 === c.ltuid
	);
	const role = h?.characters.find(r => r.uid === c.uid);
	if (!h || h.invalid || !h.cookie || !role || role.invalid) return null;
	let region: string;
	try {
		region = resolveHsrRegion(role.uid, role.region || undefined);
	} catch {
		return null;
	}
	return {
		cookie: h.cookie,
		uid: role.uid,
		region,
		nickname: role.nickname || h.hoyolabName || role.uid
	};
}
export async function runAutoMimo(client: Client, db: any) {
	let engine = engines.get(db);
	const store = getMimoStore(db);
	if (!engine) {
		engine = new MimoEngine(store, {
			account: c => mimoAccount(db, c),
			api: cookie => new MimoApi(cookie),
			locale: async owner => (await getUserLang(owner)) || "en",
			refresh: async (c, scope = "general") => {
				const accounts = await getLegacyAccounts(db, c.owner),
					index = accounts.findIndex(a => String(a.uid) === c.uid);
				if (index < 0) return false;
				let timer: ReturnType<typeof setTimeout> | undefined;
				try {
					const result = await Promise.race([
						autoRefreshCookie(
							c.owner,
							index,
							accounts[index]!.cookie,
							scope
						),
						new Promise<{ success: false }>(resolve => {
							timer = setTimeout(
								() => resolve({ success: false }),
								30000
							);
						})
					]);
					return !!result?.success;
				} finally {
					if (timer) clearTimeout(timer);
				}
			},
			redeem: async (c, code) => {
				const a = await mimoAccount(db, c);
				if (!a) return "auth";
				const shared = redeemStore(db);
				if (!reserveRedeemSlot(shared, c.uid)) return "retry";
				const region = resolveHsrRegion(c.uid, a.region);
				const params = new URLSearchParams({
					uid: c.uid,
					region,
					lang: "en-us",
					cdkey: code,
					game_biz: "hkrpg_global",
					t: String(Date.now())
				});
				const reply = await exchangeCode(
					`https://sg-hkrpg-api.hoyoverse.com/common/apicdkey/api/webExchangeCdkeyRisk?${params}`,
					{
						method: "POST",
						headers: {
							cookie: a.cookie,
							"x-rpc-signgame": "hkrpg",
							"x-rpc-app_id": "c9oqaq3s3gu8",
							"x-rpc-client_type": "4"
						}
					}
				);
				if (reply.retryAfter)
					shared.cooldown(c.uid, Date.now() + reply.retryAfter);
				return classifyRedeem(reply);
			},
			notify: async (c, result) => {
				const locale = (await getUserLang(c.owner)) || "en";
				const description =
					result.reason &&
					["auth", "uncertain", "redeemFailed"].includes(
						result.reason
					)
						? uiText(locale, result.reason as "auth")
						: uiText(locale, "result");
				try {
					const channel =
						c.notifyType === "dm"
							? (await client.users.createDM(c.owner)).id
							: c.channelId;
					if (!channel) {
						store.state(c.ltuid, { notifyType: "off" });
						return;
					}
					const payload = { ...result.payload, locale };
					const pages =
						payload.points?.earned ||
						payload.accounts.some(
							(account: any) => account.codes.length
						)
							? await buildMimoRedeemCards(payload).catch(
									() => []
								)
							: [];
					// Without a card the summary goes in the message itself; its first line
					// repeats the heading that `description` already gives.
					const summary = redeemSummaryText(payload)
						.split("\n")
						.slice(1)
						.join("\n");
					for (let i = 0; i < Math.max(1, pages.length); i++) {
						const nonce = createHash("sha256")
							.update(`${result.id}:${i}`)
							.digest("hex")
							.slice(0, 24);
						await client.rest.post(
							Routes.channelMessages(channel),
							{
								body: {
									content:
										`${c.tag && i === 0 ? `<@${c.owner}> ` : ""}${description}${pages.length || !summary ? "" : `\n${summary}`}`.slice(
											0,
											1900
										),
									nonce,
									enforce_nonce: true,
									allowed_mentions: {
										parse: [],
										users: c.tag && i === 0 ? [c.owner] : []
									}
								},
								...(pages.length
									? {
											files: [
												{
													data: pages[i]!,
													name: `mimo-${i + 1}.png`
												}
											]
										}
									: {})
							}
						);
					}
				} catch (e) {
					if (classifyPermanentNotificationError(e)) {
						store.state(c.ltuid, { notifyType: "off" });
						return;
					}
					throw e;
				}
			}
		});
		engines.set(db, engine);
	}
	await engine.tick();
}

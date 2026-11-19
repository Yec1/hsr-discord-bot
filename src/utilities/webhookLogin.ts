import { processLoginQueue, startLoginQueue, type LoginRole, type LoginResult, type BindOptions } from './loginQueue.js';
import { getAccountGameRoles } from "./gameRoles.js";
/** Resolve every server role on login; record cards only supply display metadata. */
import { database, client } from "@/index.js";
import { updateAccountInfo } from "@/utilities/index.js";
import {
	getLegacyAccounts,
	upsertHoyolab,
	upsertCharacter,
	type Character
} from "@/utilities/accountStore.js";
import { getConfig } from "@/utilities/core/config.js";
import Logger from "@/utilities/core/logger.js";
import {
	type EnrichedGameCard
} from "@/utilities/core/supabase.js";

export interface BindResult {
	uid: string;
	nickname?: string;
	updated: boolean;
	bound?: BindResult[];
	region?:string | undefined;
	skipped?:LoginRole[];
	code?:string | undefined;
}

const log = new Logger("WebLogin");
const HSR_GAME_ID = 6;

/** Parse a cookie string into a key→value map. */
function parseCookieMap(cookieStr: string): Record<string, string> {
	return Object.fromEntries(
		cookieStr.split(";").map(p => {
			const [k, ...v] = p.trim().split("=");
			return [k!.trim(), v.join("=").trim()];
		})
	);
}

/** Extract stoken + ltmid_v2 from a raw cookie string for Hoyolab storage. */
function extractStokenFields(
	cookieStr: string
): { stoken: string; ltmid_v2: string } | null {
	try {
		const m = parseCookieMap(cookieStr);
		const stoken = m["stoken"];
		const ltmid_v2 = m["ltmid_v2"] ?? m["account_mid_v2"] ?? m["mid"];
		if (!stoken || !ltmid_v2) return null;
		return { stoken, ltmid_v2 };
	} catch {
		return null;
	}
}

/**
 * Exchange stoken → ltoken_v2 + cookie_token_v2 and return an enriched cookie string.
 * Returns null on any failure (caller should fall back to raw cookie).
 * Mirrors ZZZ's exchangeStokenForCookies but uses Node crypto directly.
 */
async function getTokensFromStokenInternal(
	stoken: string,
	ltuid_v2: string,
	ltmid_v2: string
): Promise<string | null> {
	const { createHash } = await import("node:crypto");
	const t = Math.floor(Date.now() / 1000);
	const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
	const r = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
	const APP_LOGIN_DS_SALT = "6s25p5ox5y14umn1p61aqyyvbvvl3lrt";
	const ds = createHash("md5")
		.update(`salt=${APP_LOGIN_DS_SALT}&t=${t}&r=${r}&b=&q=`)
		.digest("hex");
	const dsHeader = `${t},${r},${ds}`;
	const cookieStr = `stoken=${stoken}; ltuid_v2=${ltuid_v2}; ltmid_v2=${ltmid_v2}; mid=${ltmid_v2}`;

	try {
		const response = await fetch(
			"https://sg-public-api.hoyoverse.com/account/ma-passport/token/getBySToken",
			{
				method: "POST",
				headers: {
					"content-type": "application/json",
					"x-rpc-app_id": "c9oqaq3s3gu8",
					ds: dsHeader,
					Cookie: cookieStr
				},
				body: JSON.stringify({ dst_token_types: [2, 4] })
			}
		);
		if (!response.ok) return null;
		const data: any = await response.json();
		if (data?.retcode !== 0 || !data?.data?.tokens) return null;
		let ltoken_v2 = "";
		let cookie_token_v2 = "";
		for (const token of data.data.tokens) {
			if (token.token_type === 2) ltoken_v2 = token.token;
			if (token.token_type === 4) cookie_token_v2 = token.token;
		}
		if (!ltoken_v2) return null;
		return [
			`stoken=${stoken}`,
			`ltuid_v2=${ltuid_v2}`,
			`ltoken_v2=${ltoken_v2}`,
			`cookie_token_v2=${cookie_token_v2}`,
			`ltmid_v2=${ltmid_v2}`,
			`account_id_v2=${ltuid_v2}`,
			`account_mid_v2=${ltmid_v2}`,
			`mid=${ltmid_v2}`
		].join("; ");
	} catch {
		return null;
	}
}

async function checkAccountLimit(discordUserId: string): Promise<void> {
	const config = getConfig();
	if (config.DEVIDS.includes(discordUserId)) return;
	const accounts = await getLegacyAccounts(database, discordUserId);
	if (accounts.length >= 5) {
		throw new Error("Account limit (5) exceeded");
	}
}

async function notifyBound(_discordUserId: string, _uid: string, _nickname?: string): Promise<void> {
	// DM notification removed — users see the newly bound account immediately
	// when they next use any command or autocomplete.
}

export async function bindCookieToUser(
	discordUserId: string,
	cookieStr: string,
	hoyolabIcon?: string,
  options:BindOptions = {}
): Promise<BindResult> {
	log.info(`[bind] start user=${discordUserId} cookieLen=${cookieStr.length}`);

	// Web-login cookies contain stoken but not ltoken_v2, which getUserGameInfo needs.
	// Exchange stoken → ltoken_v2 first (same pattern as ZZZ bot).
	let apiCookie = cookieStr;
	try {
		const m = parseCookieMap(cookieStr);
		const stoken = m["stoken"];
		const uid = m["ltuid_v2"] ?? m["account_id_v2"];
		const mid = m["ltmid_v2"] ?? m["account_mid_v2"] ?? m["mid"];
		if (stoken && uid && mid) {
			log.info(`[bind] exchanging stoken for ltoken_v2…`);
			const refreshed = await getTokensFromStokenInternal(stoken, uid, mid);
			if (refreshed) {
				apiCookie = refreshed;
				log.info(`[bind] stoken exchange OK cookieLen=${apiCookie.length}`);
			} else {
				log.warn(`[bind] stoken exchange returned null, falling back to raw cookie`);
			}
		}
	} catch (e: any) {
		log.warn(`[bind] stoken exchange failed, falling back to raw cookie: ${e?.message ?? e}`);
	}

	const roles = await getAccountGameRoles(apiCookie, HSR_GAME_ID);
  if (!roles.length) throw new Error("找不到崩鐵角色資料");
  const bound:BindResult[]=(options.alreadyBound??[]).map(r=>({...r,updated:true}));
  const skipped:LoginRole[]=[];
  const accounts=await getLegacyAccounts(database,discordUserId);
  const existing=new Set(accounts.map(a=>String(a.uid)));
  let count=accounts.length;
  for(const role of roles) {
    if(bound.some(r=>r.uid===role.uid))continue;
    const updated=existing.has(role.uid);
    if(!updated&&!getConfig().DEVIDS.includes(discordUserId)&&count>=5) {
      skipped.push({...role,error:'account_limit'}); continue;
    }
    try {
      options.assertLease?.();
      await updateAccountInfo(discordUserId,{uid:role.uid,cookie:apiCookie,nickname:role.nickname,region:role.region});
      bound.push({...role,updated});if(!updated){existing.add(role.uid);count++;}
    } catch {skipped.push({...role,error:'save_failed'});}
  }
  if(!bound.length) {
    if(!options.assertLease)throw new Error('Account save failed or limit exceeded');
    return {uid:'',updated:false,bound,skipped,code:skipped.every(r=>r.error==='account_limit')?'account_limit':'sync_error'};
  }

	// Patch stoken/ltmid_v2 onto the Hoyolab record for silent cookie refresh.
	const ltuid_v2 = parseCookieMap(apiCookie)["ltuid_v2"] ?? parseCookieMap(apiCookie)["account_id_v2"];
	const stokenPatch = extractStokenFields(cookieStr); // use original cookie for stoken
	if (ltuid_v2 && (stokenPatch || hoyolabIcon !== undefined)) {
		try {
      options.assertLease?.();
			await upsertHoyolab(database as any, discordUserId, {
				ltuid_v2,
				cookie: apiCookie,
				...stokenPatch,
				...(hoyolabIcon !== undefined ? { hoyolabIcon } : {}),
			});
			log.info(`[bind] stoken stored for ltuid=${ltuid_v2}`);
		} catch (e: any) {
      if(!options.assertLease)throw e;
      return {...bound[0]!,bound,skipped,code:"sync_error"};
		}
	}

	return { ...bound[0]!, bound, skipped, code:skipped.length?(skipped.every(r=>r.error==="account_limit")?"account_limit":"sync_error"):undefined };
}

export async function bindFromEnriched(
	discordUserId: string,
	ltuid_v2: string,
	cookieStr: string,
	card: EnrichedGameCard,
	fetchedAt: string,
	hoyolabIcon?: string
): Promise<BindResult> {
	log.info(
		`[bindFromEnriched] start user=${discordUserId} uid=${card.game_role_id} ltuid=${ltuid_v2}`
	);

	const uid = String(card.game_role_id);

	// Mirror legacy account-limit semantics: only enforce when adding a NEW slot.
	const existing = await getLegacyAccounts(database, discordUserId);
	const isNew = !existing.some(a => a.uid === uid);
	if (isNew) await checkAccountLimit(discordUserId);

	const cover = card.background_image_v2 || card.background_image || undefined;
	const character: Character = {
		uid,
		nickname: card.nickname ?? null,
		region: card.region ?? null,
		lastUpdate: new Date().toISOString(),
		invalid: false,
		level: card.level,
		region_name: card.region_name,
		stats: (card.data ?? []).slice(0, 4),
		enrichedAt: fetchedAt,
		...(cover !== undefined ? { cover } : {}),
		...(card.logo !== undefined ? { logo: card.logo } : {}),
		...(card.game_name !== undefined ? { game_name: card.game_name } : {})
	};

	await upsertHoyolab(database as any, discordUserId, {
		ltuid_v2,
		cookie: cookieStr,
		hoyolabName: null,
		...extractStokenFields(cookieStr),
		...(hoyolabIcon !== undefined ? { hoyolabIcon } : {}),
	});
	await upsertCharacter(database as any, discordUserId, ltuid_v2, character);
	log.info(`[bindFromEnriched] OK uid=${uid} updated=${!isNew}`);

	await notifyBound(discordUserId, uid, card.nickname);

	return { uid, nickname: card.nickname, updated: !isNew };
}

export async function bindHoyolabOnly(
	discordUserId: string,
	ltuid_v2: string,
	cookieStr: string
): Promise<void> {
	log.info(
		`[bindHoyolabOnly] storing hoyolab record (no HSR card) user=${discordUserId} ltuid=${ltuid_v2}`
	);
	await upsertHoyolab(database as any, discordUserId, {
		ltuid_v2,
		cookie: cookieStr,
		hoyolabName: null,
		...extractStokenFields(cookieStr),
	});
	// No character row, no DM, no slot consumed.
}


async function processRow(row: Parameters<Parameters<typeof processLoginQueue>[0]>[0], cookie:string, options:BindOptions):Promise<LoginResult> {
  const icon=typeof row.hoyo_account?.avatar_url==='string'?row.hoyo_account.avatar_url:undefined;
  let res:BindResult;
  try {res=await bindCookieToUser(row.discord_id,cookie,icon,options);}
  catch(e){
    if(e instanceof Error && e.message==='找不到崩鐵角色資料') {
      options.assertLease?.(); await bindHoyolabOnly(row.discord_id,row.ltuid_v2,cookie);
      return {status:'no_roles',roles:[]};
    }
    throw e;
  }
  const roles=(res.bound??[res]).filter(r=>r.uid).map(r=>({uid:r.uid,nickname:r.nickname??'',region:r.region}));
  for(const card of row.enriched?.cards??[]) {
    if(card.game_id!==6||!roles.some(r=>r.uid===String(card.game_role_id)))continue;
    options.assertLease?.();
    try { await upsertCharacter(database,row.discord_id,row.ltuid_v2,{
      uid:String(card.game_role_id),nickname:card.nickname,region:card.region,lastUpdate:new Date().toISOString(),invalid:false,
      level:card.level,region_name:card.region_name,stats:(card.data??[]).slice(0,4),enrichedAt:row.enriched!.fetched_at,
      ...(card.logo?{logo:card.logo}:{}),...(card.game_name?{game_name:card.game_name}:{}),
      ...(card.background_image_v2||card.background_image?{cover:card.background_image_v2||card.background_image}:{})
    }); } catch {log.warn('[WebLogin] optional display metadata unavailable');}
  }
  return {status:!res.code&&!res.skipped?.length?'success':roles.length?'partial':'failed',roles,skipped:res.skipped,code:res.code};
}
export async function drainPendingLogins(discordUserId:string):Promise<BindResult[]> {
  try{return (await processLoginQueue(processRow,discordUserId)).map(r=>({...r,updated:true}));}catch{return [];}
}
export function startWebLoginSync(){startLoginQueue(processRow);}

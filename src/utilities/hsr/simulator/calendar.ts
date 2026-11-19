import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import axios from "axios";
import Database from "better-sqlite3";
import { getHsrRegion } from "@yeci226/hoyoapi";
import { getLegacyAccounts, type DbAdapter } from "../../accountStore.js";
import type { OfficialCache } from "./catalog.js";

export const CALENDAR_URL =
	"https://sg-act-public-api.hoyolab.com/event/game_record/hkrpg/api/get_act_calender";

// Same request signature as @yeci226/hoyoapi. Axios bounds requests and catches DNS errors.
function signature(): string {
	const time = Math.floor(Date.now() / 1000),
		random = randomBytes(3).toString("hex");
	const hash = createHash("md5")
		.update(`salt=6s25p5ox5y14umn1p61aqyyvbvvl3lrt&t=${time}&r=${random}`)
		.digest("hex");
	return `${time},${random},${hash}`;
}

export function calendarUserId(): string | undefined {
	if (process.env.SIMULATOR_CALENDAR_USER_ID)
		return process.env.SIMULATOR_CALENDAR_USER_ID;
	const path = join(process.cwd(), "data/simulator-settings.json");
	return existsSync(path)
		? JSON.parse(readFileSync(path, "utf8")).calendarUserId
		: undefined;
}

/** Read only the explicitly configured user's binding; migrations stay in memory. */
export async function readCalendarAccount(
	userId: string,
	path = join(process.cwd(), "json.sqlite")
) {
	if (!/^\d{15,22}$/.test(userId))
		throw new Error("Invalid simulator calendar user ID");
	const db = new Database(path, { readonly: true });
	let root: Record<string, unknown>;
	try {
		const row = db
			.prepare("SELECT json FROM json WHERE ID = ?")
			.get(userId) as { json: string } | undefined;
		root = row ? JSON.parse(row.json) : {};
	} finally {
		db.close();
	}
	const keyOf = (key: string) => key.slice(userId.length + 1);
	const memory: DbAdapter = {
		get: <T>(key: string) => root[keyOf(key)] as T | undefined,
		set: (key, value) => {
			root[keyOf(key)] = value;
		},
		delete: key => {
			delete root[keyOf(key)];
		},
		has: key => keyOf(key) in root
	};
	const account = (await getLegacyAccounts(memory, userId)).find(
		a => a.cookie && /^\d{8,10}$/.test(a.uid) && !a.invalid
	);
	if (!account)
		throw new Error(
			"Configured simulator calendar account has no valid binding"
		);
	return { cookie: account.cookie, uid: account.uid };
}

export async function fetchOfficialCalendar(
	userId = calendarUserId(),
	accountReader = readCalendarAccount
): Promise<OfficialCache> {
	if (!userId)
		throw new Error("Simulator calendar account is not configured");
	const { cookie, uid } = await accountReader(userId);
	const cache: OfficialCache = {};
	// Never persist or log the account credentials, UID, or request object.
	for (const [locale, language] of [
		["tw", "zh-tw"],
		["cn", "zh-cn"],
		["en", "en-us"]
	] as const) {
		try {
			const { data: response } = await axios.get(CALENDAR_URL, {
				timeout: 15000,
				maxContentLength: 5 * 1024 * 1024,
				maxRedirects: 0,
				params: { server: getHsrRegion(Number(uid)), role_id: uid },
				headers: {
					Cookie: cookie,
					DS: signature(),
					Referer: "https://act.hoyolab.com/",
					"x-rpc-language": language,
					"x-rpc-app_version": "1.5.0",
					"x-rpc-client_type": "5"
				}
			});
			if (response.retcode !== 0)
				throw new Error(
					`Official calendar returned ${Number(response.retcode)}`
				);
			const data = response.data as OfficialCache[string]["data"];
			if (
				!data ||
				typeof data.cur_game_version !== "string" ||
				!Array.isArray(data.avatar_card_pool_list) ||
				!Array.isArray(data.equip_card_pool_list)
			)
				throw new Error("Invalid official calendar response");
			cache[locale] = {
				fetchedAt: Date.now(),
				data: {
					cur_game_version: data.cur_game_version,
					avatar_card_pool_list: data.avatar_card_pool_list,
					equip_card_pool_list: data.equip_card_pool_list
				}
			};
		} catch {
			throw new Error(
				`Official calendar refresh failed (${locale}); check the configured account binding`
			);
		}
	}
	return cache;
}

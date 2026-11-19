import Database from "better-sqlite3";
import path from "node:path";
import { MimoApi } from "../utilities/mimo/api.js";
import { legacyMimoConfigs } from "../utilities/mimo/migration.js";
import type { Hoyolab } from "../utilities/accountStore.js";

// No mutations, cookie refresh, purchases, redemption or Discord messages.
const file = process.argv[2];
if (!file)
	throw new Error(
		"Pass the production json.sqlite path for read-only validation"
	);
const db = new Database(path.resolve(file), {
	readonly: true,
	fileMustExist: true
});
const read = (id: string): any => {
	const row = db.prepare("SELECT json FROM json WHERE ID=?").get(id) as
		| { json: string }
		| undefined;
	return row ? JSON.parse(row.json) : undefined;
};
const legacy = read("autoMimo") || {};
let total = 0,
	ready = 0,
	choose = 0,
	auth = 0,
	duplicate = 0,
	legacyOnly = 0;
let sample: Hoyolab | undefined;
const ids = new Set<string>();
for (const owner of Object.keys(legacy)) {
	const root = read(owner);
	const accounts: Hoyolab[] = root?.hoyolabs || [];
	if (!accounts.length && root?.account?.length) legacyOnly++;
	for (const c of legacyMimoConfigs(
		owner,
		legacy[owner],
		accounts,
		Date.now()
	)) {
		if (ids.has(c.ltuid)) {
			duplicate++;
			continue;
		}
		ids.add(c.ltuid);
		total++;
		if (c.enabled) ready++;
		if (c.reason === "choose") choose++;
		if (c.reason === "auth") auth++;
	}
	sample ||= accounts.find(
		h => !h.invalid && h.cookie && h.characters.some(c => !c.invalid)
	);
}
console.log(
	JSON.stringify({
		migrationPreview: {
			subscribers: Object.keys(legacy).length,
			accounts: total,
			enabled: ready,
			chooseRecipient: choose,
			invalidLogin: auth,
			duplicateAccounts: duplicate,
			legacyOnlyOwners: legacyOnly
		}
	})
);
if (!sample) throw new Error("No eligible account for a read-only API check");
const api = new MimoApi(sample.cookie);
const game = await api.game();
if (!game) throw new Error("HSR Mimo activity missing");
const tasks = await api.tasks(game.version_id);
const offers = await api.shop(game.version_id);
const history = await api.history(game.version_id);
console.log(
	JSON.stringify({
		officialApi: {
			gameId: game.game_id,
			version: game.version_id,
			tasks: tasks.length,
			claimable: tasks.filter(t => t.status === 1).length,
			supportedOffers: offers.map(o => ({
				kind: o.kind,
				cost: o.cost,
				quantity: o.reward.quantity,
				stock: o.stock,
				status: o.status
			})),
			historyRecords: history.length
		}
	})
);
db.close();

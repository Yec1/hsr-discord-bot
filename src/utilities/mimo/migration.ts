import { getHoyolabs, type Hoyolab } from "../accountStore.js";
import { defaultMimoConfig, MimoStore, type MimoConfig } from "./store.js";

export interface LegacyMimoConfig {
	channelId?: string;
	tag?: string | boolean;
}

/** A multi-server HoYoLAB account requires an explicit reward recipient. */
export function legacyMimoConfigs(
	owner: string,
	old: LegacyMimoConfig,
	accounts: Hoyolab[],
	now: number
): MimoConfig[] {
	return accounts
		.filter(h => h.characters.length)
		.map(h => {
			const valid = h.characters.filter(c => !c.invalid);
			const role = valid[0] || h.characters[0]!;
			const ready = !h.invalid && !!h.cookie && valid.length === 1;
			return {
				...defaultMimoConfig(owner, h.ltuid_v2, ready ? role.uid : ""),
				enabled: ready,
				notifyType: old.channelId ? "channel" : "dm",
				...(old.channelId ? { channelId: old.channelId } : {}),
				tag: old.tag === true || old.tag === "true",
				nextAt: now,
				...(!ready
					? { reason: valid.length > 1 ? "choose" : "auth" }
					: {})
			};
		});
}

/** Persist a marker per owner so disabling or editing never gets undone on restart. */
export async function migrateLegacyMimo(
	db: any,
	store: MimoStore,
	onlyOwner?: string
): Promise<number> {
	store.sql.exec(
		"CREATE TABLE IF NOT EXISTS mimo_legacy_migrations (owner TEXT PRIMARY KEY, migrated_at INTEGER NOT NULL)"
	);
	const old = (await db.get("autoMimo")) || {};
	const owners = onlyOwner ? [onlyOwner] : Object.keys(old);
	let imported = 0;
	for (const owner of owners) {
		if (
			!old[owner] ||
			store.sql
				.prepare("SELECT 1 FROM mimo_legacy_migrations WHERE owner=?")
				.get(owner)
		)
			continue;
		const configs = legacyMimoConfigs(
			owner,
			old[owner],
			await getHoyolabs(db, owner),
			Date.now()
		);
		store.sql.transaction(() => {
			if (
				store.sql
					.prepare(
						"SELECT 1 FROM mimo_legacy_migrations WHERE owner=?"
					)
					.get(owner)
			)
				return;
			for (const config of configs) {
				if (store.get(config.ltuid)) continue;
				store.putConfig(config);
				imported++;
			}
			store.sql
				.prepare("INSERT INTO mimo_legacy_migrations VALUES (?,?)")
				.run(owner, Date.now());
		})();
	}
	return imported;
}

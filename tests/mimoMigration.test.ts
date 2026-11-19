import Database from "better-sqlite3";
import {
	legacyMimoConfigs,
	migrateLegacyMimo
} from "../src/utilities/mimo/migration";
import { MimoStore } from "../src/utilities/mimo/store";
import { getHoyolabs, type Hoyolab } from "../src/utilities/accountStore";
jest.mock("../src/utilities/accountStore", () => ({ getHoyolabs: jest.fn() }));

const account = (overrides: Partial<Hoyolab> = {}): Hoyolab => ({
	ltuid_v2: "h",
	cookie: "test",
	hoyolabName: "Test",
	invalid: false,
	lastUpdate: "",
	characters: [
		{
			uid: "800000001",
			nickname: "Test",
			region: "prod_official_asia",
			invalid: false,
			lastUpdate: ""
		}
	],
	...overrides
});

test("preserves existing subscriptions, channel and mention; defaults only to Stellar Jade", () => {
	expect(
		legacyMimoConfigs(
			"u",
			{ channelId: "c", tag: "true" },
			[account()],
			100
		)[0]
	).toMatchObject({
		enabled: true,
		uid: "800000001",
		owner: "u",
		order: ["stellarJade"],
		notifyType: "channel",
		channelId: "c",
		tag: true,
		nextAt: 100
	});
});
test("does not pick a recipient arbitrarily for multi-server or invalid accounts", () => {
	const h = account();
	h.characters.push({ ...h.characters[0]!, uid: "600000001" });
	expect(legacyMimoConfigs("u", {}, [h], 0)[0]).toMatchObject({
		enabled: false,
		uid: "",
		reason: "choose"
	});
	expect(
		legacyMimoConfigs("u", {}, [account({ invalid: true })], 0)[0]
	).toMatchObject({ enabled: false, reason: "auth" });
});
test("migration is idempotent and cannot re-enable a stopped subscription or steal another owner's account", async () => {
	const sql = new Database(":memory:");
	const store = new MimoStore(sql);
	const db = { get: async () => ({ u: { channelId: "c" }, other: {} }) };
	jest.mocked(getHoyolabs).mockResolvedValue([account()]);
	expect(await migrateLegacyMimo(db, store)).toBe(1);
	expect(store.get("h")?.owner).toBe("u");
	store.state("h", { enabled: false });
	expect(await migrateLegacyMimo(db, store)).toBe(0);
	expect(store.get("h")?.enabled).toBe(false);
	expect(
		sql.prepare("SELECT COUNT(*) AS n FROM mimo_legacy_migrations").get()
	).toEqual({ n: 2 });
	sql.close();
});

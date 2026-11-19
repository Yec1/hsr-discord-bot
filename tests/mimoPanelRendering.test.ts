import Database from "better-sqlite3";
import { ContainerBuilder } from "discord.js";
import { MimoStore, defaultMimoConfig } from "../src/utilities/mimo/store.js";
import { openMimoSettings } from "../src/utilities/mimo/panel.js";
import {
	__settingSessions,
	handleSettingPanel
} from "../src/utilities/mimo/panelUi.js";

let mockStore: MimoStore;
jest.mock("../src/utilities/core/logger.js", () => ({
	__esModule: true,
	default: class {
		error() {}
	}
}));
jest.mock("../src/utilities/mimo/runtime.js", () => ({
	getMimoStore: () => mockStore,
	mimoAccount: async () => ({
		cookie: "fake",
		uid: "800000001",
		nickname: "Test"
	})
}));
jest.mock("../src/utilities/accountStore.js", () => ({
	getHoyolabs: async () => [
		{
			ltuid_v2: "h",
			cookie: "fake",
			hoyolabName: "Test",
			invalid: false,
			characters: [
				{ uid: "800000001", nickname: "開拓者", invalid: false }
			]
		}
	]
}));
jest.mock("../src/utilities/mimo/api.js", () => ({
	MimoApi: class {
		async game() {
			return { version_id: 46 };
		}
		async shop() {
			return [{ kind: "stellarJade", cost: 300 }];
		}
	}
}));

afterEach(() => __settingSessions.clear());
test("all Mimo panel pages serialize as valid Discord components with real PNG previews", async () => {
	const sql = new Database(":memory:");
	mockStore = new MimoStore(sql);
	mockStore.putConfig(defaultMimoConfig("owner", "h", "800000001"));
	const interaction: any = {
		user: { id: "owner" },
		guildId: "guild",
		deferred: true,
		editReply: jest.fn()
	};
	await openMimoSettings({} as any, interaction, { get: async () => "tw" });
	const session = [...__settingSessions.values()][0]!;
	for (const page of [
		"home",
		"account",
		"rewards",
		"priority",
		"notification",
		"history"
	]) {
		if (["account", "rewards", "priority", "notification"].includes(page))
			await session.action(session, `edit-${page}`, {} as any);
		else session.page = page;
		const message = await session.render(session);
		expect(() =>
			new ContainerBuilder(message.components[0]).toJSON()
		).not.toThrow();
		if (!["notification", "history"].includes(page))
			expect(message.files[0].attachment.subarray(1, 4).toString()).toBe(
				"PNG"
			);
	}
	const intruder: any = {
		isMessageComponent: () => true,
		customId: `mimoui:${session.token}:toggle`,
		user: { id: "intruder" },
		reply: jest.fn()
	};
	await handleSettingPanel(intruder);
	expect(intruder.reply).toHaveBeenCalledWith(
		expect.objectContaining({ flags: 64 })
	);
	expect(mockStore.get("h")?.enabled).toBe(false);
	sql.close();
});

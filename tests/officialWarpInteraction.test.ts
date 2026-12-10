const state = new Map<string, any>();
const database = {
	get: jest.fn(async (key: string) => state.get(key) ?? null),
	set: jest.fn(async (key: string, value: any) => state.set(key, value)),
	delete: jest.fn(async (key: string) => state.delete(key))
};

jest.mock("@/index.js", () => ({ database }));
jest.mock("@/utilities/index.js", () => ({
	getRandomColor: jest.fn(),
	getResolvedUserLocale: jest.fn(async () => "tw")
}));
jest.mock("@/utilities/accountStore.js", () => ({
	getLegacyAccounts: jest.fn(async () => [])
}));
jest.mock("@/utilities/hsr/officialWarp.js", () => ({
	OFFICIAL_WARP_POOL_ORDER: ["character"],
	OFFICIAL_WARP_LABELS: {
		tw: { character: "角色" },
		cn: { character: "角色" },
		en: { character: "Character" }
	},
	getOfficialWarpStore: jest.fn(async () => ({ poolCards: [] })),
	syncOfficialWarpAccount: jest.fn()
}));
jest.mock("@/utilities/canvas/officialWarpCard.js", () => ({
	formatPoolVersion: (value: string) => value,
	getOfficialWarpBannerMenuPage: () => ({
		cards: [],
		page: 1,
		pageCount: 1,
		hasPrevious: false,
		hasNext: false
	}),
	getOfficialWarpViewPool: () => null,
	renderOfficialWarpCard: jest.fn(async ({ page }: { page: number }) => ({
		buffer: Buffer.from("image"),
		page: Math.min(2, Math.max(1, page)),
		pageCount: 2
	})),
	toOfficialWarpLocale: () => "tw"
}));

import warpCommand from "@/commands/slash/hsr/warp.js";

it("restores official warp navigation state from the database", async () => {
	state.clear();
	state.set("officialWarpMessage:message-1", {
		ownerId: "user-1",
		uid: "800000001",
		nickname: null,
		view: "overview",
		page: 1,
		bannerMenuPage: 1,
		locale: "tw",
		stale: false,
		expiresAt: Date.now() + 60_000
	});
	const interaction = {
		customId: "official_warp_next",
		locale: "zh-TW",
		message: { id: "message-1" },
		user: { id: "user-1" },
		isStringSelectMenu: () => false,
		deferUpdate: jest.fn(async () => undefined),
		editReply: jest.fn(async () => undefined),
		reply: jest.fn(async () => undefined)
	} as any;

	await (warpCommand as any).handleOfficialWarpComponent(interaction);

	expect(interaction.deferUpdate).toHaveBeenCalled();
	expect(interaction.editReply).toHaveBeenCalled();
	expect(state.get("officialWarpMessage:message-1").page).toBe(2);
});

it("starts the HoYoLAB sync before waiting for Discord to acknowledge /warp log", async () => {
	const { getLegacyAccounts } = jest.requireMock("@/utilities/accountStore.js");
	const { syncOfficialWarpAccount } = jest.requireMock(
		"@/utilities/hsr/officialWarp.js"
	);
	getLegacyAccounts.mockResolvedValueOnce([
		{ uid: "800000001", nickname: "Trailblazer", cookie: "c" }
	]);
	const order: string[] = [];
	syncOfficialWarpAccount.mockImplementationOnce(async () => {
		order.push("sync");
		return { poolCards: [] };
	});
	const interaction = {
		user: { id: "user-1" },
		locale: "zh-TW",
		options: {
			getSubcommand: () => "log",
			getString: () => null
		},
		deferReply: jest.fn(async () => {
			order.push("defer");
		}),
		editReply: jest.fn(async () => ({ id: "message-2" })),
		reply: jest.fn(async () => undefined)
	} as any;

	await (warpCommand as any).execute(interaction, (key: string) => key, "tw");

	expect(order).toEqual(["sync", "defer"]);
	expect(interaction.editReply).toHaveBeenCalledTimes(1);
	expect(state.get("officialWarpMessage:message-2")?.stale).toBe(false);
});

it("still answers from the stored archive when the sync started before the defer fails", async () => {
	const { getLegacyAccounts } = jest.requireMock("@/utilities/accountStore.js");
	const { syncOfficialWarpAccount } = jest.requireMock(
		"@/utilities/hsr/officialWarp.js"
	);
	jest.spyOn(console, "error").mockImplementation(() => {});
	getLegacyAccounts.mockResolvedValueOnce([
		{ uid: "800000001", nickname: null, cookie: "c" }
	]);
	syncOfficialWarpAccount.mockRejectedValueOnce(new Error("retcode -100"));
	const interaction = {
		user: { id: "user-1" },
		locale: "zh-TW",
		options: {
			getSubcommand: () => "log",
			getString: () => null
		},
		deferReply: jest.fn(async () => undefined),
		editReply: jest.fn(async () => ({ id: "message-3" })),
		reply: jest.fn(async () => undefined)
	} as any;

	await (warpCommand as any).execute(interaction, (key: string) => key, "tw");

	expect(interaction.editReply).toHaveBeenCalledTimes(1);
	expect(state.get("officialWarpMessage:message-3")?.stale).toBe(true);
});

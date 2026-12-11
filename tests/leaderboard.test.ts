import { readFileSync } from "node:fs";
import {
	finalMessage,
	startFakeDiscord,
	syntheticLeaderboard,
	translator
} from "./bench/leaderboardHarness";

const mockStore = new Map<string, string>();
const mockChars = JSON.parse(
	readFileSync("src/assets/data/characters_cht.json", "utf8")
);
let mockMenuDelayMs = 0;

jest.mock("@/index.js", () => ({
	database: {
		// quick.db shape: one JSON row per first key segment, dotted keys read inside it
		get: async (key: string) => {
			const [row, ...path] = key.split(".");
			const raw = mockStore.get(row!);
			if (raw === undefined) return null;
			let value = JSON.parse(raw);
			for (const k of path) value = value?.[k];
			return value ?? null;
		}
	}
}));
jest.mock("@/utilities/index.js", () => ({
	getRandomColor: () => "#ffffff",
	getResolvedUserLocale: async () => {
		if (mockMenuDelayMs)
			await new Promise(resolve => setTimeout(resolve, mockMenuDelayMs));
		return "tw";
	}
}));
jest.mock("@/utilities/hsr/jsonManager.js", () => ({
	loadCharacterNamesData: async () => mockChars,
	loadLightConeNamesData: async () => ({})
}));
jest.mock("axios", () => ({
	__esModule: true,
	default: { get: async () => ({ data: mockChars }) }
}));

import command from "@/commands/slash/hsr/leaderboard.js";
import { handleLeaderboard } from "@/handlers/selectMenu/leaderboard.js";
import { oldExecute, oldHandleLeaderboard } from "./bench/leaderboard.old";

const board = syntheticLeaderboard(mockChars);
const firstId = Object.keys(board)[1]!;
let discord: Awaited<ReturnType<typeof startFakeDiscord>>;

beforeAll(async () => {
	discord = await startFakeDiscord(() => 5);
});
afterAll(async () => {
	await discord.close();
});
beforeEach(() => {
	mockStore.clear();
	mockStore.set("LeaderBoard", JSON.stringify(board));
	mockMenuDelayMs = 0;
	discord.seen.length = 0;
});

async function run(fn: () => Promise<void>) {
	discord.seen.length = 0;
	await fn();
	return [...discord.seen];
}

describe("/leaderboard", () => {
	it("answers with one reply carrying the same menus as before", async () => {
		const before = await run(() =>
			oldExecute(discord.slash(), translator as any)
		);
		const after = await run(() =>
			command.execute(discord.slash(), translator as any)
		);

		expect(before).toHaveLength(3);
		expect(after).toHaveLength(1);
		expect(after[0]!.body.type).toBe(4); // CHANNEL_MESSAGE_WITH_SOURCE, not ephemeral
		expect(finalMessage(after)).toEqual(finalMessage(before));
		expect(finalMessage(after).components.length).toBeGreaterThan(1);
	});

	it("shows the same no-data message when the board is empty or missing", async () => {
		for (const stored of [JSON.stringify({}), undefined]) {
			if (stored === undefined) mockStore.delete("LeaderBoard");
			else mockStore.set("LeaderBoard", stored);
			const before = await run(() =>
				oldExecute(discord.slash(), translator as any)
			);
			const after = await run(() =>
				command.execute(discord.slash(), translator as any)
			);
			expect(after).toHaveLength(1);
			expect(finalMessage(after)).toEqual(finalMessage(before));
			expect(finalMessage(after).embeds[0].title).toBe("leaderboard_NoData");
		}
	});

	it("defers first when building the menus is slow, then edits", async () => {
		mockMenuDelayMs = 1700;
		const after = await run(() =>
			command.execute(discord.slash(), translator as any)
		);
		expect(after.map(r => r.method)).toEqual(["POST", "PATCH"]);
		expect(after[0]!.body.type).toBe(5); // DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE
		mockMenuDelayMs = 0;
		const before = await run(() =>
			oldExecute(discord.slash(), translator as any)
		);
		expect(finalMessage(after)).toEqual(finalMessage(before));
	});
});

describe("/leaderboard when Discord rejects the reply", () => {
	it("fails the command when nothing reached the user", async () => {
		const expired = Object.assign(new Error("Unknown interaction"), {
			code: 10062
		});
		const interaction: any = {
			createdTimestamp: Date.now(),
			user: { id: "300" },
			locale: "zh-TW",
			deferred: false,
			replied: false,
			reply: jest.fn(async () => {
				throw expired;
			}),
			editReply: jest.fn()
		};
		await expect(
			command.execute(interaction, translator as any)
		).rejects.toBe(expired);
		expect(interaction.reply).toHaveBeenCalledTimes(2); // menus, then the error embed
	});
});

describe("leaderboard select menu", () => {
	it("answers with one update carrying the same embed and menus as before", async () => {
		const before = await run(() =>
			oldHandleLeaderboard(discord.select(firstId), translator as any, firstId)
		);
		const after = await run(() =>
			handleLeaderboard(discord.select(firstId), translator as any, firstId)
		);

		expect(before).toHaveLength(2);
		expect(after).toHaveLength(1);
		expect(after[0]!.body.type).toBe(7); // UPDATE_MESSAGE
		expect(finalMessage(after)).toEqual(finalMessage(before));
		expect(finalMessage(after).embeds[0].author.name).toContain(
			mockChars[firstId].name
		);
	});

	it("matches the old output for a character with a single entry and an unknown id", async () => {
		// same error wrapper as runHandler in events/selectMenu.ts
		const runHandler = async (
			interaction: any,
			handler: typeof handleLeaderboard,
			id: string
		) => {
			try {
				await handler(interaction, translator as any, id);
			} catch {
				await interaction
					.editReply({ embeds: [{ title: "DrawError" }], components: [] })
					.catch(() => {});
			}
		};
		for (const id of [Object.keys(board)[0]!, "123456"]) {
			const before = await run(() =>
				runHandler(discord.select(id), oldHandleLeaderboard, id)
			);
			const after = await run(() =>
				runHandler(discord.select(id), handleLeaderboard, id)
			);
			expect(finalMessage(after)).toEqual(finalMessage(before));
		}
	});
});

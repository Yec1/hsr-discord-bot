/**
 * Benchmark for /leaderboard and its character select menu, old code vs new code.
 * Not part of the test run. Run:
 *   LB_JSON=<copy of the LeaderBoard row> npx jest --config jest.config.cjs \
 *     --testMatch "**\/bench/**\/leaderboard.bench.ts" --runInBand
 *
 * Real: discord.js interaction objects and REST queue, SQLite read + JSON.parse of the LeaderBoard
 * row (better-sqlite3, in memory, same query quick.db runs), the on-disk character file read, menu
 * and embed building.
 * Simulated: Discord answers an interaction callback (defer / reply / update) after CALLBACK_MS and
 * a webhook edit of the reply after EDIT_MS. Defaults come from production telemetry (8 days to
 * 2026-12-11): /account calls that make one callback have a median of 395 ms (n=122); /leaderboard
 * (defer + two edits, ~5 ms local work) has a median of 1663 ms (n=74), so an edit is ~634 ms.
 * DISCORD_MS=<n> sets both to n. The GitHub characters.json download in the old select-menu path
 * takes GITHUB_MS (default 280 ms; 235, 275, 776 ms measured from the production Mac).
 * Without LB_JSON a synthetic 40-character board is used.
 */
import { existsSync, readFileSync } from "node:fs";
import Database from "better-sqlite3";
import {
	finalMessage,
	startFakeDiscord,
	syntheticLeaderboard,
	translator
} from "./leaderboardHarness";

const CALLBACK_MS = Number(process.env.DISCORD_MS ?? process.env.CALLBACK_MS ?? 395);
const EDIT_MS = Number(process.env.DISCORD_MS ?? process.env.EDIT_MS ?? 634);
const GITHUB_MS = Number(process.env.GITHUB_MS ?? 280);
const RUNS = Number(process.env.RUNS ?? 10);
const CHAR_FILE = "src/assets/data/characters_cht.json";

const mockSql = new Database(":memory:");
mockSql.exec("CREATE TABLE json (ID TEXT PRIMARY KEY, json TEXT)");
const mockSelect = mockSql.prepare("SELECT json FROM json WHERE ID = ?");

jest.mock("@/index.js", () => ({
	database: {
		get: async (key: string) => {
			const [row, ...path] = key.split(".");
			const hit = mockSelect.get(row) as { json: string } | undefined;
			if (!hit) return null;
			let value = JSON.parse(hit.json);
			for (const k of path) value = value?.[k];
			return value ?? null;
		}
	}
}));
jest.mock("@/utilities/index.js", () => ({
	getRandomColor: () => "#ffffff",
	getResolvedUserLocale: async (userId: string) => {
		mockSelect.get(userId); // getUserLang reads the user's row
		return "tw";
	}
}));
jest.mock("@/utilities/hsr/jsonManager.js", () => ({
	// as the real loadCharacterNamesData: read and parse the local file on every call
	loadCharacterNamesData: async () =>
		JSON.parse(readFileSync("src/assets/data/characters_cht.json", "utf8")),
	loadLightConeNamesData: async () => ({})
}));
jest.mock("axios", () => ({
	__esModule: true,
	default: {
		get: async () => {
			await new Promise(resolve =>
				setTimeout(resolve, Number(process.env.GITHUB_MS ?? 280))
			);
			return {
				data: JSON.parse(
					require("node:fs").readFileSync(
						"src/assets/data/characters_cht.json",
						"utf8"
					)
				)
			};
		}
	}
}));

import command from "@/commands/slash/hsr/leaderboard.js";
import { handleLeaderboard } from "@/handlers/selectMenu/leaderboard.js";
import { oldExecute, oldHandleLeaderboard } from "./leaderboard.old";
import { getSelectMenu } from "@/utilities/hsr/selectmenu.js";

jest.setTimeout(600_000);

const stats = (xs: number[]) => {
	const s = [...xs].sort((a, b) => a - b);
	const mean = s.reduce((a, b) => a + b, 0) / s.length;
	return `median ${s[Math.floor(s.length / 2)]!.toFixed(0)} ms, mean ${mean.toFixed(0)}, min ${s[0]!.toFixed(0)}, max ${s[s.length - 1]!.toFixed(0)} (n=${s.length})`;
};

it("old vs new", async () => {
	const lbPath = process.env.LB_JSON ?? "";
	const chars = JSON.parse(readFileSync(CHAR_FILE, "utf8"));
	const boardJson =
		lbPath && existsSync(lbPath)
			? readFileSync(lbPath, "utf8").trim()
			: JSON.stringify(syntheticLeaderboard(chars));
	mockSql.prepare("INSERT INTO json VALUES (?, ?)").run("LeaderBoard", boardJson);
	const ids = Object.keys(JSON.parse(boardJson)).filter(
		id => JSON.parse(boardJson)[id].score?.length
	);

	let live = false;
	const discord = await startFakeDiscord(path =>
		!live ? 0 : path.endsWith("/callback") ? CALLBACK_MS : EDIT_MS
	);
	const time = async (fn: () => Promise<void>) => {
		discord.seen.length = 0;
		const start = performance.now();
		const wall = Date.now();
		await fn();
		const handler = performance.now() - start;
		const seen = [...discord.seen];
		return { handler, visible: seen[seen.length - 1]!.end - wall, seen };
	};

	// Discord answering at once: local work plus loopback HTTP and discord.js overhead
	live = false;
	const local: Record<string, number[]> = { oldSlash: [], newSlash: [], oldMenu: [], newMenu: [] };
	for (let i = 0; i < RUNS + 2; i++) {
		const id = ids[i % ids.length]!;
		const r = [
			await time(() => oldExecute(discord.slash(), translator as any)),
			await time(() => command.execute(discord.slash(), translator as any)),
			await time(() => handleLeaderboard(discord.select(id), translator as any, id))
		];
		if (i < 2) continue; // warm-up
		local.oldSlash!.push(r[0]!.handler);
		local.newSlash!.push(r[1]!.handler);
		local.newMenu!.push(r[2]!.handler);
	}

	// the local work of the new /leaderboard alone, in process (DB read + parse, file read, menus)
	const menuOnly: number[] = [];
	for (let i = 0; i < RUNS + 2; i++) {
		const start = performance.now();
		await getSelectMenu(discord.slash() as any, translator, "leaderboard");
		if (i >= 2) menuOnly.push(performance.now() - start);
	}

	live = true;
	const rows: Record<string, { handler: number[]; visible: number[]; requests: number }> = {};
	const add = (key: string, r: Awaited<ReturnType<typeof time>>) => {
		rows[key] ??= { handler: [], visible: [], requests: r.seen.length };
		rows[key]!.handler.push(r.handler);
		rows[key]!.visible.push(r.visible);
	};
	const same: boolean[] = [];
	for (let i = 0; i < RUNS; i++) {
		const id = ids[(i * 7) % ids.length]!;
		const a = await time(() => oldExecute(discord.slash(), translator as any));
		const b = await time(() => command.execute(discord.slash(), translator as any));
		const c = await time(() =>
			oldHandleLeaderboard(discord.select(id), translator as any, id)
		);
		const d = await time(() =>
			handleLeaderboard(discord.select(id), translator as any, id)
		);
		add("/leaderboard old", a);
		add("/leaderboard new", b);
		add("select menu old", c);
		add("select menu new", d);
		same.push(
			JSON.stringify(finalMessage(a.seen)) === JSON.stringify(finalMessage(b.seen)) &&
				JSON.stringify(finalMessage(c.seen)) === JSON.stringify(finalMessage(d.seen))
		);
	}
	await discord.close();

	const lines = [
		`board: ${lbPath && existsSync(lbPath) ? `real copy, ${boardJson.length} bytes` : "synthetic"}, ${ids.length} characters with scores; CALLBACK_MS=${CALLBACK_MS} EDIT_MS=${EDIT_MS} GITHUB_MS=${GITHUB_MS}`,
		`in-process local work of new /leaderboard (getSelectMenu): ${stats(menuOnly)}`,
		`Discord answering at once, old /leaderboard: ${stats(local.oldSlash!)}`,
		`Discord answering at once, new /leaderboard: ${stats(local.newSlash!)}`,
		`Discord answering at once, new select menu: ${stats(local.newMenu!)}`,
		...Object.entries(rows).map(
			([k, v]) =>
				`${k} (${v.requests} Discord requests): handler ${stats(v.handler)}; final message visible ${stats(v.visible)}`
		),
		`final message identical old vs new: ${same.filter(Boolean).length}/${same.length}`
	];
	console.log(lines.join("\n"));
	expect(same.every(Boolean)).toBe(true);
});

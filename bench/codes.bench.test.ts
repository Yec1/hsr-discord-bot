/**
 * /codes benchmark: baseline handler (c517e68, bench/redeem.old.ts) vs the current
 * handler, run in real time against stubs. Network latencies are injected from what
 * production shows; the HoYoverse redeem endpoint is simulated with the cooldown
 * rule measured in production (counted attempt < 4.5 s after the previous counted
 * attempt -> retcode -2016; -2016 and auth replies start no window).
 *
 * Run: npx jest --config jest.config.cjs --roots <rootDir>/bench bench/codes.bench.test.ts
 */
const LAT = {
	defer: 350, // Discord ack; fastest prod /codes calls are 376-430 ms in total
	edit: 250, // Discord editReply / followUp
	redeem: 300, // webExchangeCdkeyRisk round trip
	refresh: 800, // autoRefreshCookie: verifyLToken + token refresh, 2 HTTP calls
	updateCookie: 400, // fetch_cookie_accountinfo
	codesMiss: 430, // hoyo-codes.seria.moe measured from the Mac, cold TLS
	codesHit: 3, // quick.db read
	render: 300 // result card canvas
};
const WINDOW = 4500;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

const mockState: any = { cacheHit: true, codes: [] as string[] };

function mockDb() {
	let sql: any;
	try {
		const SQLite = require("better-sqlite3");
		sql = new SQLite(":memory:");
	} catch {
		const { DatabaseSync } = require("node:sqlite");
		sql = new DatabaseSync(":memory:");
		sql.transaction = (fn: any) => () => {
			sql.exec("BEGIN IMMEDIATE");
			try {
				const v = fn();
				sql.exec("COMMIT");
				return v;
			} catch (e) {
				sql.exec("ROLLBACK");
				throw e;
			}
		};
	}
	const values = new Map<string, any>();
	return {
		driver: { database: sql },
		get: async (k: string) => values.get(k),
		set: async (k: string, v: any) => void values.set(k, v),
		delete: async (k: string) => void values.delete(k),
		has: async (k: string) => values.has(k)
	};
}
const mockDatabase = mockDb();

jest.mock("@/index.js", () => ({ database: mockDatabase }));
jest.mock("@/utilities/core/logger.js", () => ({
	__esModule: true,
	default: class {
		info() {}
		warn() {}
		error() {}
		success() {}
	}
}));
jest.mock("@/utilities/core/i18n.js", () => ({
	resolveBotLocale: () => "tw",
	toHoyoLabLocale: () => "zh-tw"
}));
jest.mock("@/utilities/index.js", () => ({
	failedReply: async () => {},
	getRandomColor: () => "#123456",
	getUserUid: async (userId: string) => mockState.uidOf(userId),
	getRedeemCodes: async () => {
		await new Promise(r => setTimeout(r, mockState.cacheHit ? 3 : 430));
		return mockState.codes.map((code: string) => ({ code, rewards: "60 jade" }));
	},
	updateCookie: async () => {
		await new Promise(r => setTimeout(r, 400));
	},
	autoRefreshCookie: async () => {
		await new Promise(r => setTimeout(r, 800));
		return { success: true };
	}
}));
jest.mock("@/utilities/accountStore.js", () => ({
	getLegacyAccountAtIndex: async (_db: any, userId: string) => ({
		uid: mockState.uidOf(userId),
		cookie: "ltoken_v2=x; cookie_token_v2=y",
		nickname: "n"
	}),
	getLegacyAccounts: async (_db: any, userId: string) => [
		{ uid: mockState.uidOf(userId), cookie: "cookie_token_v2=y" }
	]
}));
jest.mock("@/utilities/canvas/redeemCard.js", () => ({
	buildHSRRedeemCards: async (account: any) => {
		mockState.lastCard = account.codes;
		await new Promise(r => setTimeout(r, 300));
		return [Buffer.from("png")];
	}
}));

import oldCmd from "./redeem.old";
import newCmd from "../src/commands/slash/hsr/redeem";

// --- HoYoverse redeem endpoint simulator (per uid) ---
const accounts = new Map<string, { last: number; claimed: Set<string> }>();
const stats = { sent: 0, cooldown: 0 };
(global as any).fetch = async (url: string) => {
	const u = new URL(url);
	const uid = u.searchParams.get("uid")!;
	const code = u.searchParams.get("cdkey")!;
	await wait(LAT.redeem / 2);
	const acc = accounts.get(uid) ?? { last: -Infinity, claimed: new Set() };
	accounts.set(uid, acc);
	stats.sent++;
	let retcode: number;
	if (Date.now() - acc.last < WINDOW) {
		retcode = -2016;
		stats.cooldown++;
	} else {
		retcode = acc.claimed.has(code) ? -2017 : 0;
		acc.claimed.add(code);
		acc.last = Date.now();
	}
	await wait(LAT.redeem / 2);
	return { json: async () => ({ retcode, message: "" }) };
};

let nextUser = 0;
function newUser() {
	const userId = `u${++nextUser}`;
	return userId;
}
mockState.uidOf = (userId: string) => String(800000000 + Number(userId.slice(1)));

function interaction(userId: string, sub: string, opts: Record<string, string> = {}) {
	return {
		locale: "zh-TW",
		user: { id: userId },
		memberPermissions: { has: () => false },
		channel: { id: "c" },
		options: {
			getSubcommand: () => sub,
			getString: (k: string) => opts[k] ?? null,
			getUser: () => null
		},
		deferReply: () => wait(LAT.defer),
		editReply: () => wait(LAT.edit),
		followUp: () => wait(LAT.edit)
	} as any;
}
const tr = (k: string) => k;

async function timed(cmd: any, userId: string, sub: string, opts: any = {}) {
	const t = Date.now();
	await cmd.execute(interaction(userId, sub, opts), tr, "tw");
	return Date.now() - t;
}
async function settle() {
	await wait(1500); // let background cookie upkeep finish between runs
}

const results: string[] = [];
function report(name: string, oldMs: number[], newMs: number[], extra = "") {
	const avg = (a: number[]) => Math.round(a.reduce((s, x) => s + x, 0) / a.length);
	const line = `${name.padEnd(44)} old ${String(avg(oldMs)).padStart(6)} ms  new ${String(avg(newMs)).padStart(6)} ms  x${(avg(oldMs) / avg(newMs)).toFixed(2)}  n=${oldMs.length} ${extra}`;
	results.push(line);
	console.log(line);
}

const CODES10 = ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8", "A9", "A10"];
jest.setTimeout(30 * 60 * 1000);

afterAll(() => console.log("\n" + results.join("\n")));

test.each([
	["list, cache hit", true],
	["list, cache miss", false]
])("%s", async (name, hit) => {
	mockState.codes = CODES10;
	mockState.cacheHit = hit;
	const o: number[] = [];
	const n: number[] = [];
	for (let i = 0; i < 5; i++) {
		o.push(await timed(oldCmd, newUser(), "list"));
		n.push(await timed(newCmd, newUser(), "list"));
	}
	report(name as string, o, n);
});

test("redeemall, nothing to redeem (cache hit)", async () => {
	mockState.codes = [];
	mockState.cacheHit = true;
	const o: number[] = [];
	const n: number[] = [];
	for (let i = 0; i < 3; i++) {
		o.push(await timed(oldCmd, newUser(), "redeemall"));
		await settle();
		n.push(await timed(newCmd, newUser(), "redeemall"));
		await settle();
	}
	report("redeemall, 0 codes", o, n);
});

test("single redeem (new code, cache miss)", async () => {
	mockState.codes = CODES10;
	mockState.cacheHit = false;
	const o: number[] = [];
	const n: number[] = [];
	for (let i = 0; i < 3; i++) {
		o.push(await timed(oldCmd, newUser(), "redeem", { code: "A1" }));
		await settle();
		n.push(await timed(newCmd, newUser(), "redeem", { code: "A1" }));
		await settle();
	}
	report("redeem (single code)", o, n);
});

function failedOnCard() {
	return (mockState.lastCard as any[]).filter(c => c.status === "failed").length;
}

test.each([[3], [10]])("redeemall, %i new codes: one run and until-all-redeemed", async count => {
	mockState.codes = CODES10.slice(0, count as number);
	mockState.cacheHit = true;
	const reps = count === 10 ? 1 : 2;
	const o1: number[] = [];
	const n1: number[] = [];
	const oAll: number[] = [];
	const nAll: number[] = [];
	let oFail = 0;
	let nFail = 0;
	let oRuns = 0;
	let nRuns = 0;
	for (let r = 0; r < reps; r++) {
		for (const [cmd, one, all] of [
			[oldCmd, o1, oAll],
			[newCmd, n1, nAll]
		] as const) {
			const user = newUser();
			let total = 0;
			let runs = 0;
			for (;;) {
				const ms = await timed(cmd, user, "redeemall");
				total += ms;
				runs++;
				if (runs === 1) {
					one.push(ms);
					if (cmd === oldCmd) oFail += failedOnCard();
					else nFail += failedOnCard();
				}
				await settle();
				const left = (mockState.lastCard as any[]).filter(c => c.status === "failed").length;
				if (!left || runs >= 10) break;
			}
			all.push(total);
			if (cmd === oldCmd) oRuns += runs;
			else nRuns += runs;
		}
	}
	report(`redeemall, ${count} new codes: first run`, o1, n1, `failed on card: old ${oFail / reps}, new ${nFail / reps}`);
	report(`redeemall, ${count} new codes: until all redeemed`, oAll, nAll, `runs: old ${oRuns / reps}, new ${nRuns / reps}`);
});

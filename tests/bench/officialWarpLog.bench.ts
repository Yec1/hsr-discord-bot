/**
 * Benchmark for `/warp log` (official HoYoLAB warp archive sync + stats card).
 * Not part of `npm test`. Run:
 *   WARP_ICON_DIR=<dir with official icon PNGs> npx jest --config jest.config.cjs \
 *     --testMatch "**\/bench/**\/*.bench.ts" --runInBand
 *
 * Everything that would leave the machine is stubbed with a fixed delay:
 *   - HoYoLAB API (pool_stat, five_star_list): API_MS per request (default 150,
 *     measured 95-170 ms unauthenticated from the production Mac).
 *   - Icon CDN (act-webstatic.hoyoverse.com / act.hoyolab.com): IMG_MS per
 *     image (default 150, measured 50-270 ms from the production Mac), bytes
 *     served from WARP_ICON_DIR.
 *   - Discord: deferReply DEFER_MS, editReply EDIT_MS.
 * Canvas drawing, image decoding and WebP encoding run for real.
 */
import {
	readFileSync,
	existsSync,
	mkdirSync,
	rmSync,
	writeFileSync
} from "node:fs";
import { basename, join } from "node:path";

process.env.NODE_ENV = "bench";

const API_MS = Number(process.env.API_MS ?? 150);
const IMG_MS = Number(process.env.IMG_MS ?? 150);
const DEFER_MS = Number(process.env.DEFER_MS ?? 200);
const EDIT_MS = Number(process.env.EDIT_MS ?? 350);
const RUNS = Number(process.env.RUNS ?? 6);
const PAGE_SIZE = Number(process.env.PAGE_SIZE ?? 20);
const ICON_DIR = process.env.WARP_ICON_DIR ?? "";
const EVIDENCE = process.env.WARP_EVIDENCE ?? "";
const LABEL = process.env.WARP_LABEL ?? "run";

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const state = new Map<string, string>();
const database = {
	get: async (key: string) =>
		state.has(key) ? JSON.parse(state.get(key)!) : null,
	set: async (key: string, value: unknown) => {
		state.set(key, JSON.stringify(value));
		return value;
	},
	delete: async (key: string) => state.delete(key),
	has: async (key: string) => state.has(key)
};
const account = {
	uid: "800000001",
	nickname: "Trailblazer",
	cookie: "ltoken_v2=x; ltuid_v2=1; e_hkrpg_token=bench; _HYVUUID=dev"
};

jest.mock("@/index.js", () => ({ database, client: {} }));
jest.mock("@/utilities/index.js", () => ({
	getRandomColor: () => "#ffffff",
	getResolvedUserLocale: async () => "tw",
	autoRefreshCookie: jest.fn()
}));
jest.mock("@/utilities/accountStore.js", () => ({
	getLegacyAccounts: async () => [account],
	getBoundUserIds: () => [],
	getLegacyAccountAtIndex: jest.fn(),
	updateAccountCookieAtIndex: jest.fn()
}));
jest.mock("@/utilities/core/logger.js", () => ({
	__esModule: true,
	default: class {
		info = jest.fn();
		error = jest.fn();
	}
}));
jest.mock("@/utilities/hsr/simulator/discord.js", () => ({
	executeSimulator: jest.fn(),
	executeSimulatorSettings: jest.fn(),
	simulatorCommand: () => (s: any) =>
		s.setName("simulator").setDescription("x"),
	simulatorSettingsCommand: () => (s: any) =>
		s.setName("simulator-setting").setDescription("x")
}));

// ---- network stubs ---------------------------------------------------------
interface Span {
	kind: string;
	start: number;
	end: number;
}
let spans: Span[] = [];
let t0 = 0;
const now = () => performance.now() - t0;

function iconFile(url: string): string {
	return join(ICON_DIR, basename(new URL(url).pathname));
}

// Remote image fetch as the base code does it (loadImage(url) through the
// shared LRU): CDN latency, then decode.
jest.mock("@/utilities/hsr/imageCache.js", () => {
	const { loadImage } = jest.requireActual("@napi-rs/canvas");
	return {
		getSharedImage: async (url: string) => {
			const start = now();
			if (/^https?:/.test(url)) await sleep(IMG_MS);
			const image = await loadImage(
				/^https?:/.test(url) ? readFileSync(iconFile(url)) : url
			);
			spans.push({ kind: "image", start, end: now() });
			return image;
		},
		clearSharedImageCache: () => undefined
	};
});

// Disk-cached asset downloads (simulator/assets.ts) go through axios.
jest.mock("axios", () => {
	const get = async (url: string) => {
		const parsed = new URL(url);
		if (
			parsed.hostname !== "act-webstatic.hoyoverse.com" &&
			parsed.hostname !== "act.hoyolab.com"
		)
			throw new Error(`unexpected axios ${url}`);
		const start = now();
		await sleep(IMG_MS);
		const data = readFileSync(iconFile(url));
		spans.push({ kind: "imagefetch", start, end: now() });
		return { data };
	};
	return { __esModule: true, default: { get }, get };
});

const RECORD_ICONS = [
	"0ec2e70fbde2827100707d7d4b4d33e5",
	"09b8cb77475798b7e59ff030d6f3158e"
];
let cardIcons: Array<[string, string]> = [];
let recordIcons: string[] = [];
const CDN =
	"https://act-webstatic.hoyoverse.com/darkmatter/hkrpg/prod_gf_cn/item_icon_u140pe/";
const CHAR_IDS = "1003,1004,1005,1006,1014,1015,1101,1102,1104,1107,1112,1203,1204,1205,1208,1209,1211,1212,1213,1217,1218,1220,1221,1222,1225,1302,1303,1304,1305,1306".split(",");
const LC_IDS = "23000,23001,23002,23003,23004,23005,23006,23007,23008,23009,23010,23011,23012,23013,23014,23015,23016,23017,23018,23019".split(",");

interface Profile {
	name: string;
	records: Record<string, number>;
	cards: number;
}
const PROFILES: Profile[] = [
	{
		// production average: 13.2 character, 4.3 light cone, 2.4 standard, 4.3 cards
		name: "typical",
		records: {
			character: 13,
			lightCone: 5,
			collabCharacter: 0,
			collabLightCone: 0,
			standard: 3,
			newbie: 1
		},
		cards: 5
	},
	{
		// production maximum: 79 character, 38 light cone, 7 standard, 17 cards
		name: "heavy",
		records: {
			character: 79,
			lightCone: 38,
			collabCharacter: 2,
			collabLightCone: 1,
			standard: 7,
			newbie: 1
		},
		cards: 17
	}
];
const TYPES: Record<string, string> = {
	GachaType_AvatarUp: "character",
	GachaType_EquipmentUp: "lightCone",
	GachaType_CollabAvatarUp: "collabCharacter",
	GachaType_CollabEquipmentUp: "collabLightCone",
	GachaType_Standard: "standard",
	GachaType_Newbie: "newbie"
};
let profile: Profile = PROFILES[0]!;

function rawRecords(pool: string) {
	const count = profile.records[pool] ?? 0;
	const ids = pool.toLowerCase().includes("light") ? LC_IDS : CHAR_IDS;
	const list: any[] = [{ got_item: false, gacha_count: 37 }];
	for (let i = 0; i < count; i++) {
		const icon = recordIcons[(i * 7 + pool.length) % recordIcons.length]!;
		list.push({
			got_item: true,
			uuid: `${pool}-${i}`,
			gacha_count: 10 + ((i * 37) % 80),
			is_up: i % 3 !== 1,
			item: {
				item_id: ids[(i * 5 + pool.length) % ids.length],
				name: `item ${i}`,
				icon: `${CDN}${icon}.png`,
				rarity: 5
			}
		});
	}
	return list;
}

function rawCards(pool: "character" | "lightCone") {
	const total = profile.cards;
	const count = pool === "character" ? Math.ceil(total / 2) : Math.floor(total / 2);
	return Array.from({ length: count }, (_, i) => {
		const [icon, big] = cardIcons[(i * 2 + (pool === "character" ? 0 : 1)) % cardIcons.length]!;
		return {
			gacha_id: `${pool}-${i}`,
			version: `4.${8 - i}.0`,
			pool_name: pool === "character" ? "晴音和鳴" : "銘心之萃",
			total_count: 40 + i * 13,
			up_count: i % 3,
			up_item: {
				item_id: "1309",
				name: "x",
				icon: `${CDN}${icon}.png`,
				big_icon: `${CDN}${big}.png`,
				rarity: 5
			}
		};
	});
}

const json = (body: unknown) =>
	new Response(JSON.stringify(body), {
		status: 200,
		headers: { "content-type": "application/json" }
	});

async function fakeFetch(input: any): Promise<Response> {
	const url = new URL(String(input instanceof Request ? input.url : input));
	const start = now();
	if (url.hostname === "sg-act-public-api.hoyolab.com") {
		await sleep(API_MS);
		const pool = TYPES[url.searchParams.get("gacha_type") ?? ""]!;
		let response: Response;
		if (url.pathname.endsWith("/pool_stat")) {
			response = json({
				retcode: 0,
				data: { cards: rawCards(pool as "character" | "lightCone") }
			});
		} else {
			const all = rawRecords(pool);
			const offset = Number(url.searchParams.get("max_id") ?? 0);
			const list = all.slice(offset, offset + PAGE_SIZE);
			const next = offset + PAGE_SIZE;
			response = json({
				retcode: 0,
				data: {
					list,
					version_id: "4.8",
					has_more: next < all.length,
					next_max_id: String(next)
				}
			});
		}
		spans.push({ kind: "api", start, end: now() });
		return response;
	}
	if (
		url.hostname === "act-webstatic.hoyoverse.com" ||
		url.hostname === "act.hoyolab.com"
	) {
		await sleep(IMG_MS);
		const bytes = readFileSync(iconFile(url.href));
		spans.push({ kind: "imagefetch", start, end: now() });
		return new Response(bytes, {
			status: 200,
			headers: { "content-type": "image/png" }
		});
	}
	throw new Error(`unexpected fetch ${url.href}`);
}

// ---- harness ---------------------------------------------------------------
function interaction() {
	const result: { files: any[] } = { files: [] };
	return {
		result,
		value: {
			id: "interaction-1",
			user: { id: "user-1" },
			locale: "zh-TW",
			options: {
				getSubcommand: () => "log",
				getString: () => null
			},
			deferReply: async () => {
				const start = now();
				await sleep(DEFER_MS);
				spans.push({ kind: "defer", start, end: now() });
			},
			reply: async () => undefined,
			editReply: async (payload: any) => {
				const start = now();
				await sleep(EDIT_MS);
				result.files = payload.files ?? [];
				spans.push({ kind: "edit", start, end: now() });
				return { id: "message-1" };
			}
		}
	};
}

function summary(kind: string) {
	const list = spans.filter(span => span.kind === kind);
	if (!list.length) return "-";
	const start = Math.min(...list.map(s => s.start));
	const end = Math.max(...list.map(s => s.end));
	return `${list.length}x ${start.toFixed(0)}..${end.toFixed(0)}`;
}

const median = (values: number[]) => {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)]!;
};

describe("official warp log benchmark", () => {
	let warp: any;
	let canvasModule: any;
	let encodeMs: number[] = [];

	beforeAll(() => {
		if (!ICON_DIR || !existsSync(ICON_DIR))
			throw new Error("Set WARP_ICON_DIR to the official icon folder");
		const urls = readFileSync(join(ICON_DIR, "..", "icon-urls.txt"), "utf8")
			.trim()
			.split(/\r?\n/);
		cardIcons = urls
			.filter(line => line.startsWith("card|"))
			.map(line => {
				const [, icon, big] = line.split("|");
				return [
					basename(icon!, ".png"),
					basename(big!, ".png")
				] as [string, string];
			});
		recordIcons = [
			...RECORD_ICONS,
			...urls
				.filter(line => line.startsWith("rec|"))
				.map(line => basename(line.split("|")[1]!, ".png"))
		];
		(globalThis as any).fetch = fakeFetch;
		canvasModule = jest.requireActual("@napi-rs/canvas");
		const proto = Object.getPrototypeOf(canvasModule.createCanvas(1, 1));
		for (const method of ["toBuffer", "encode"]) {
			const original = proto[method];
			if (typeof original !== "function") continue;
			proto[method] = function (this: any, ...args: any[]) {
				if (this.width !== 1280) return original.apply(this, args);
				const start = performance.now();
				const value = original.apply(this, args);
				if (value && typeof value.then === "function")
					return value.then((buffer: Buffer) => {
						encodeMs.push(performance.now() - start);
						return buffer;
					});
				encodeMs.push(performance.now() - start);
				return value;
			};
		}
		warp = require("@/commands/slash/hsr/warp.js").default;
	});

	function clearDiskCache() {
		const { assetPath } = jest.requireActual(
			"@/utilities/hsr/simulator/assets.js"
		);
		const urls = [
			"https://act.hoyolab.com/sr/event/gt-aio/gacha-records/bg.b456cad1.png",
			...cardIcons.flatMap(([a, b]) => [`${CDN}${a}.png`, `${CDN}${b}.png`]),
			...recordIcons.map(icon => `${CDN}${icon}.png`)
		];
		for (const url of urls) rmSync(assetPath(url), { force: true });
	}

	it.each(
		PROFILES.flatMap(p => [
			[p.name, "first sync, icons not cached on disk"],
			[p.name, "repeat sync, archive stored, icons cached on disk"]
		])
	)("%s / %s", async (profileName, scenario) => {
		profile = PROFILES.find(p => p.name === profileName)!;
		const totals: number[] = [];
		const lines: string[] = [];
		for (let run = 0; run < RUNS; run++) {
			// Fresh module state each run: no warm image cache, no warm names.
			jest.isolateModules(() => {
				warp = require("@/commands/slash/hsr/warp.js").default;
			});
			state.clear();
			if (scenario.startsWith("first")) clearDiskCache();
			if (scenario.startsWith("repeat")) {
				// An earlier /warp log in the same worker stored the archive.
				// The base code's shared 40-entry image LRU is modelled as
				// evicted by other renders in between (the mock has no cache).
				t0 = performance.now();
				await warp.execute(interaction().value, (key: string) => key, "tw");
			}
			spans = [];
			encodeMs = [];
			const { value, result } = interaction();
			t0 = performance.now();
			await warp.execute(value, (key: string) => key, "tw");
			const total = now();
			totals.push(total);
			lines.push(
				`run ${run}: total ${total.toFixed(0)} ms | defer ${summary("defer")} | api ${summary("api")} | image ${summary("image")} ${summary("imagefetch")} | encode ${encodeMs.map(v => v.toFixed(0)).join(",")} | edit ${summary("edit")}`
			);
			expect(result.files).toHaveLength(1);
		}
		console.log(
			`[${LABEL}] ${profileName} / ${scenario} (API ${API_MS} ms, image ${IMG_MS} ms, defer ${DEFER_MS} ms, edit ${EDIT_MS} ms, page size ${PAGE_SIZE})\n` +
				lines.join("\n") +
				`\nmedian ${median(totals).toFixed(0)} ms, mean ${(totals.reduce((a, b) => a + b, 0) / totals.length).toFixed(0)} ms (n=${totals.length}, first run included)`
		);
	}, 120_000);

	it("writes evidence renders for a fixed archive", async () => {
		if (!EVIDENCE) return;
		mkdirSync(EVIDENCE, { recursive: true });
		profile = PROFILES[1]!;
		const { renderOfficialWarpCard } = require("@/utilities/canvas/officialWarpCard.js");
		const { mergeOfficialWarpStore } = require("@/utilities/hsr/officialWarp.js");
		// Build a store from the fake API with a fixed timestamp.
		const snapshot: any = { observedAt: "2026-12-01T00:00:00.000Z", poolCards: [], pools: {} };
		for (const pool of ["character", "lightCone"] as const)
			snapshot.poolCards.push(
				...rawCards(pool).map((raw: any) => ({
					gachaId: raw.gacha_id,
					pool,
					version: raw.version,
					poolName: raw.pool_name,
					totalCount: raw.total_count,
					upCount: raw.up_count,
					upItem: {
						itemId: raw.up_item.item_id,
						name: raw.up_item.name,
						icon: raw.up_item.icon,
						bigIcon: raw.up_item.big_icon,
						rarity: 5
					}
				}))
			);
		for (const pool of Object.values(TYPES)) {
			const raws = rawRecords(pool);
			snapshot.pools[pool] = {
				versionId: "4.8",
				currentPity: 37,
				records: raws.slice(1).map((raw: any) => ({
					sourceId: raw.uuid,
					item: {
						itemId: raw.item.item_id,
						name: raw.item.name,
						icon: raw.item.icon,
						rarity: 5
					},
					gachaCount: raw.gacha_count,
					isUp: raw.is_up
				}))
			};
		}
		const store = mergeOfficialWarpStore(null, snapshot, "command");
		const views = [
			["overview", 1],
			["overview", 2],
			["character", 1],
			["lightCone", 2],
			["standard", 1],
			["banner:character:character-0", 1],
			["banner:lightCone:lightCone-1", 1]
		] as const;
		for (const [view, page] of views) {
			for (const locale of ["tw", "en"] as const) {
				const rendered = await renderOfficialWarpCard({
					store,
					uid: "800000001",
					nickname: "Trailblazer",
					view,
					page,
					locale
				});
				const image = await canvasModule.loadImage(rendered.buffer);
				const canvas = canvasModule.createCanvas(image.width, image.height);
				canvas.getContext("2d").drawImage(image, 0, 0);
				writeFileSync(
					join(EVIDENCE, `${LABEL}-${view.replace(/:/g, "_")}-p${page}-${locale}.png`),
					canvas.toBuffer("image/png")
				);
			}
		}
	}, 120_000);
});

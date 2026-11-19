import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validAssetUrl } from "./assets.js";
import { LIGHT_CONE_CHARACTERS } from "./pairs.js";
import type {
	SimBanner,
	SimCatalog,
	SimItem,
	SimLocale,
	PoolKind
} from "./types.js";

export const UPSTREAM =
	"https://raw.githubusercontent.com/Mantan21/HSR-Warp-Simulator/master/src/lib/data/";
export const RES =
	"https://raw.githubusercontent.com/Mar-7th/StarRailRes/master/";
export const STANDARD_CHARACTERS = [
	"1003",
	"1004",
	"1101",
	"1104",
	"1107",
	"1209",
	"1211"
];
const STANDARD_CONES = [
	"23000",
	"23002",
	"23003",
	"23004",
	"23005",
	"23012",
	"23013"
];
export interface RawItem {
	itemID: number;
	name: string;
	rarity: number;
	path: string;
	combat_type?: string;
	release?: string;
	limited?: boolean;
}
export interface RawEvent {
	patch: number;
	data: Array<{
		phase: number;
		banners: {
			character?: {
				bannerID: Array<string | string[]>;
				rateup: string[];
			};
			lightcone?: {
				bannerID: Array<string | string[]>;
				rateup: string[];
			};
		};
	}>;
}
export interface RawSource {
	characters: RawItem[];
	lightcones: RawItem[];
	banners: Array<{ id: number; featured?: string; type: string }>;
	events: RawEvent[];
}
export interface OfficialPool {
	id: string;
	version: string;
	gacha_time_type?: string;
	time_info: { start_ts: string; end_ts: string };
	avatar_list: Array<{
		item_id: string;
		item_name: string;
		rarity: string;
		icon_url?: string;
		item_url?: string;
		item_avatar_icon_path?: string;
		avatar_base_type?: string;
		damage_type?: string;
		wiki_url?: string;
	}>;
	equip_list: OfficialPool["avatar_list"];
}
export interface OfficialCache {
	[locale: string]: {
		fetchedAt: number;
		data: {
			cur_game_version: string;
			avatar_card_pool_list: OfficialPool[];
			equip_card_pool_list: OfficialPool[];
		};
	};
}
type Resource = {
	id: string;
	name: string;
	rarity: number;
	path: string;
	element?: string;
	portrait?: string;
	icon?: string;
};
export type Resources = Record<
	SimLocale,
	{
		characters: Record<string, Resource>;
		lightcones: Record<string, Resource>;
	}
>;
export const readAsset = <T>(name: string): T =>
	JSON.parse(
		readFileSync(join(process.cwd(), "src/assets/data", name), "utf8")
	);
export function localResources(): Resources {
	const result = {} as Resources;
	for (const locale of ["tw", "cn", "en"] as const) {
		const suffix = locale === "tw" ? "cht" : locale;
		const characters = readAsset<Record<string, Resource>>(
			`characters_${suffix}.json`
		);
		// The repository contains only a Traditional Chinese light-cone item index.
		const lightcones =
			locale === "tw"
				? readAsset<Record<string, Resource>>("lightcone.json")
				: {};
		result[locale] = { characters, lightcones };
	}
	return result;
}
export function versionNumber(value: string | number): number {
	const [major, minor] = String(value).split(".").map(Number);
	return (major ?? 0) * 100 + (minor ?? 0);
}
export function nonUpChoices(version: string): string[] {
	return [
		...STANDARD_CHARACTERS,
		...(versionNumber(version) >= 302 ? ["1102", "1205", "1208"] : []),
		...(versionNumber(version) >= 402 ? ["1221", "1302", "1006"] : [])
	];
}

export function buildCatalog(
	raw: RawSource,
	resources: Resources,
	now = Date.now()
): SimCatalog {
	const normalize = (text: string) =>
		text.toLowerCase().replace(/[^a-z0-9]/g, "");
	raw = structuredClone(raw);
	for (const [list, type] of [
		[raw.characters, "characters"],
		[raw.lightcones, "lightcones"]
	] as const) {
		for (const item of list) {
			const match = Object.values(resources.en[type]).find(
				r => normalize(r.name) === normalize(item.name)
			);
			if (match) item.itemID = Number(match.id);
		}
	}
	const items: Record<string, SimItem> = {};
	const slugToId = new Map<string, string>();
	for (const [kind, list] of [
		["character", raw.characters],
		["lightcone", raw.lightcones]
	] as const) {
		for (const entry of list) {
			const id = String(entry.itemID);
			if (![3, 4, 5].includes(entry.rarity))
				throw new Error(`Invalid rarity: ${id}`);
			const resourceKind =
				kind === "character" ? "characters" : "lightcones";
			const fallback = entry.name
				.split("-")
				.map(s => s[0]?.toUpperCase() + s.slice(1))
				.join(" ");
			const names = Object.fromEntries(
				(["tw", "cn", "en"] as const).map(locale => [
					locale,
					resources[locale][resourceKind][id]?.name ?? fallback
				])
			) as SimItem["names"];
			const r = resources.tw[resourceKind][id];
			items[id] = {
				id,
				slug: entry.name,
				names,
				kind,
				rarity: entry.rarity as 3 | 4 | 5,
				path: r?.path ?? entry.path,
				element: r?.element ?? entry.combat_type ?? "",
				portrait:
					RES +
					(r?.portrait ??
						`image/${kind === "character" ? "character" : "light_cone"}_portrait/${id}.png`),
				icon:
					RES +
					(r?.icon ??
						`icon/${kind === "character" ? "character" : "light_cone"}/${id}.png`)
			};
			slugToId.set(entry.name, id);
		}
	}
	// Resource indexes may contain unreleased items. They are available as metadata only;
	// only explicitly declared banner membership can make them drawable.
	for (const kind of ["character", "lightcone"] as const) {
		const key = kind === "character" ? "characters" : "lightcones";
		for (const r of Object.values(resources.tw[key])) {
			if (items[r.id]) continue;
			items[r.id] = {
				id: r.id,
				slug: r.id,
				names: Object.fromEntries(
					(["tw", "cn", "en"] as const).map(l => [
						l,
						resources[l][key][r.id]?.name ?? r.name
					])
				) as SimItem["names"],
				kind,
				rarity: r.rarity as 3 | 4 | 5,
				path: r.path,
				element: r.element ?? "",
				portrait: RES + r.portrait,
				icon: RES + r.icon
			};
		}
	}
	const idFor = (slug: string): string => {
		const id = slugToId.get(slug);
		if (!id) throw new Error(`Unknown upstream item: ${slug}`);
		return id;
	};
	// Four-star gacha additions enter the general pool the following PATCH, not phase.
	const debut = new Map<string, number>();
	for (const event of raw.events)
		for (const phase of event.data)
			for (const type of ["character", "lightcone"] as const) {
				for (const slug of phase.banners[type]?.rateup ?? []) {
					const n = versionNumber(event.patch);
					debut.set(slug, Math.min(n, debut.get(slug) ?? Infinity));
				}
			}
	const general4 = (version: string, beginner = false) =>
		[...raw.characters, ...raw.lightcones]
			.filter(item => {
				if (item.rarity !== 4) return false;
				if (item.itemID >= 21000 && item.itemID <= 21020) return true;
				if (item.release === "1.0-0") return true;
				if (beginner) return false;
				const releaseVersion = item.release
					? versionNumber(item.release.split("-")[0]!)
					: Infinity;
				return (
					Math.min(releaseVersion, debut.get(item.name) ?? Infinity) <
					versionNumber(version)
				);
			})
			.map(item => String(item.itemID));
	const base3 = (version: string) =>
		Object.values(items)
			.filter(
				item =>
					item.kind === "lightcone" &&
					item.rarity === 3 &&
					Number(item.id) <=
						(versionNumber(version) >= 400
							? 20024
							: versionNumber(version) >= 300
								? 20022
								: 20020)
			)
			.map(item => item.id);
	const catalog: SimCatalog = {
		schema: 2,
		updatedAt: now,
		items,
		banners: [],
		sources: [UPSTREAM, RES],
		warnings: []
	};
	for (const event of raw.events) {
		const version = Number(event.patch).toFixed(1);
		if (versionNumber(version) > 999) continue;
		for (const phase of event.data)
			for (const kind of ["character", "lightcone"] as const) {
				const data = phase.banners[kind];
				if (!data) continue;
				for (const entry of data.bannerID) {
					const ids = (Array.isArray(entry) ? entry : [entry]).filter(
						id =>
							![77, 78, 79, 80].includes(Number(id.split("-")[0]))
					);
					if (!ids.length) continue;
					const up5 = ids.map(bannerId => {
						const definition = raw.banners.find(
							b => b.id === Number(bannerId.split("-")[0])
						);
						if (!definition?.featured)
							throw new Error(`Unknown banner: ${bannerId}`);
						return idFor(definition.featured);
					});
					const up4 = data.rateup.map(idFor);
					catalog.banners.push({
						id: `${version}-${phase.phase}-${kind}-${up5.join("_")}`,
						version,
						phase: phase.phase,
						kind,
						group: kind,
						up5,
						up4,
						pool5:
							kind === "character"
								? [...STANDARD_CHARACTERS]
								: [...STANDARD_CONES],
						pool4: general4(version).filter(
							id => !up4.includes(id)
						),
						pool3: base3(version),
						start: null,
						end: null,
						source: UPSTREAM + `banners/events/${version}.json`,
						rules: "v1",
						...(up5.length > 1 ? { selectable: true } : {}),
						...(kind === "character" &&
						versionNumber(version) >= 302
							? { nonUpChoices: nonUpChoices(version) }
							: {})
					});
				}
			}
		catalog.banners.push({
			id: `${version}-standard`,
			version,
			phase: 0,
			kind: "standard",
			group: "standard",
			up5: [],
			up4: [],
			pool5: [...STANDARD_CHARACTERS, ...STANDARD_CONES],
			pool4: general4(version),
			pool3: base3(version),
			start: null,
			end: null,
			source: UPSTREAM,
			rules: "v1"
		});
	}
	catalog.banners.push({
		id: "beginner",
		version: "1.0",
		phase: 0,
		kind: "beginner",
		group: "beginner",
		up5: [],
		up4: [],
		pool5: [...STANDARD_CHARACTERS],
		pool4: general4("1.0", true),
		pool3: base3("1.0"),
		start: null,
		end: null,
		source: UPSTREAM,
		rules: "v1"
	});
	return catalog;
}

export function applyOfficial(
	catalog: SimCatalog,
	cache: OfficialCache
): SimCatalog {
	const next = structuredClone(catalog);
	const entries = Object.entries(cache).sort(
		(a, b) => a[1].fetchedAt - b[1].fetchedAt
	);
	const paths: Record<string, string> = {
		"1": "Warrior",
		"2": "Rogue",
		"3": "Mage",
		"4": "Shaman",
		"5": "Warlock",
		"6": "Knight",
		"7": "Priest",
		"8": "Memory",
		"9": "Elation"
	};
	const elements: Record<string, string> = {
		"1": "Physical",
		"2": "Fire",
		"4": "Ice",
		"8": "Thunder",
		"16": "Wind",
		"32": "Quantum",
		"64": "Imaginary"
	};
	// Calendar metadata is enough to register an item. Do not wait for a third-party index.
	for (const [lang, entry] of entries) {
		const locale: SimLocale = /en/.test(lang)
			? "en"
			: /cn|chs/.test(lang)
				? "cn"
				: "tw";
		for (const [kind, list] of [
			["character", entry.data.avatar_card_pool_list],
			["lightcone", entry.data.equip_card_pool_list]
		] as const)
			for (const pool of list) {
				if (
					pool.gacha_time_type &&
					pool.gacha_time_type !== "GachaTimeTypeDefault"
				)
					continue;
				for (const m of kind === "character"
					? pool.avatar_list
					: pool.equip_list) {
					if (
						!/^\d+$/.test(m.item_id) ||
						!m.item_name.trim() ||
						!["4", "5"].includes(m.rarity)
					)
						continue;
					let item = next.items[m.item_id];
					if (!item) {
						const path = paths[m.avatar_base_type ?? ""],
							element = elements[m.damage_type ?? ""];
						const icon =
							kind === "character" ? m.icon_url : m.item_url;
						if (
							!path ||
							(kind === "character" && !element) ||
							!icon ||
							!validAssetUrl(icon)
						)
							continue;
						item = next.items[m.item_id] = {
							id: m.item_id,
							slug: m.item_id,
							kind,
							rarity: Number(m.rarity) as 4 | 5,
							names: {
								tw: m.item_name,
								cn: m.item_name,
								en: m.item_name
							},
							path,
							element: element ?? "",
							icon,
							artworkPending: true,
							portrait: `${RES}image/${kind === "character" ? "character" : "light_cone"}_portrait/${m.item_id}.png`
						};
					}
					if (item.kind !== kind || item.rarity !== Number(m.rarity))
						continue;
					item.names[locale] = m.item_name;
					if (
						m.item_avatar_icon_path &&
						validAssetUrl(m.item_avatar_icon_path)
					)
						item.preview = m.item_avatar_icon_path;
					const wikiId = m.wiki_url?.match(
						/^https:\/\/wiki\.hoyolab\.com\/pc\/hsr\/entry\/(\d+)$/
					)?.[1];
					if (wikiId) item.wikiId = wikiId;
				}
			}
	}
	for (const [lang, entry] of entries) {
		const locale: SimLocale = /en/.test(lang)
			? "en"
			: /cn|chs/.test(lang)
				? "cn"
				: "tw";
		for (const [kind, list] of [
			["character", entry.data.avatar_card_pool_list],
			["lightcone", entry.data.equip_card_pool_list]
		] as const) {
			for (const pool of list) {
				if (
					pool.gacha_time_type &&
					pool.gacha_time_type !== "GachaTimeTypeDefault"
				) {
					next.warnings.push(
						`Unrecognized official pool ${pool.id}: ${pool.gacha_time_type}`
					);
					continue;
				}
				const start = Number(pool.time_info.start_ts) * 1000;
				const end = Number(pool.time_info.end_ts) * 1000;
				if (
					!/^\d+\.\d+$/.test(pool.version) ||
					!Number.isFinite(start) ||
					start <= 0 ||
					!Number.isFinite(end) ||
					end <= start
				) {
					next.warnings.push(`Invalid official schedule: ${pool.id}`);
					continue;
				}
				const members =
					kind === "character" ? pool.avatar_list : pool.equip_list;
				const missing = members.filter(m => !next.items[m.item_id]);
				if (missing.length) {
					next.warnings.push(
						`Missing items: ${missing.map(i => i.item_id).join(",")}`
					);
					continue;
				}
				for (const member of members)
					next.items[member.item_id]!.names[locale] =
						member.item_name;
				const template = [...next.banners]
					.filter(
						b =>
							b.kind === kind &&
							versionNumber(b.version) <=
								versionNumber(pool.version)
					)
					.sort(
						(a, b) =>
							versionNumber(b.version) -
								versionNumber(a.version) || b.phase - a.phase
					)[0];
				if (!template) continue;
				const up4 = members
					.filter(m => m.rarity === "4")
					.map(m => m.item_id);
				let standard = next.banners.find(
					b => b.kind === "standard" && b.version === pool.version
				);
				if (!standard || standard.inheritedFrom) {
					const base = next.banners
						.filter(
							b =>
								b.kind === "standard" &&
								versionNumber(b.version) <
									versionNumber(pool.version)
						)
						.sort(
							(a, b) =>
								versionNumber(b.version) -
								versionNumber(a.version)
						)[0];
					if (!base) continue;
					// Ordinary warps retain their rules and non-UP roster across patches.
					// Previously featured four-stars join the general pool in the following patch.
					const additions = next.banners
						.filter(
							b =>
								["character", "lightcone"].includes(b.kind) &&
								versionNumber(b.version) <
									versionNumber(pool.version)
						)
						.flatMap(b => b.up4);
					const announced = entries
						.flatMap(([, e]) => [
							...e.data.avatar_card_pool_list,
							...e.data.equip_card_pool_list
						])
						.filter(
							p =>
								(!p.gacha_time_type ||
									p.gacha_time_type ===
										"GachaTimeTypeDefault") &&
								versionNumber(p.version) <
									versionNumber(pool.version)
						)
						.flatMap(p => [...p.avatar_list, ...p.equip_list])
						.filter(
							m =>
								m.rarity === "4" &&
								next.items[m.item_id]?.rarity === 4
						)
						.map(m => m.item_id);
					const inherited: SimBanner = {
						...structuredClone(base),
						id: `${pool.version}-standard`,
						version: pool.version,
						pool4: [
							...new Set([
								...base.pool4,
								...additions,
								...announced
							])
						],
						start: Math.min(standard?.start ?? start, start),
						inheritedFrom: base.inheritedFrom ?? base.version,
						source: "HoYoLAB get_act_calender"
					};
					if (standard) Object.assign(standard, inherited);
					else {
						standard = inherited;
						next.banners.push(standard);
					}
				}
				if (standard.inheritedFrom)
					standard.start = Math.min(standard.start ?? start, start);
				for (const featured of members.filter(m => m.rarity === "5")) {
					const existing = next.banners.find(
						b =>
							b.kind === kind &&
							b.version === pool.version &&
							b.up5.includes(featured.item_id)
					);
					const banner: SimBanner = {
						...(existing ?? template),
						id:
							existing?.id ??
							`${pool.version}-official-${kind}-${pool.id}-${featured.item_id}`,
						version: pool.version,
						phase:
							existing?.phase ??
							[
								...new Set(
									list
										.filter(p => p.version === pool.version)
										.map(p => Number(p.time_info.start_ts))
								)
							]
								.sort((a, b) => a - b)
								.indexOf(start / 1000) + 1,
						selectable: existing?.selectable ?? false,
						up5: existing?.up5 ?? [featured.item_id],
						up4,
						pool4: standard.pool4.filter(id => !up4.includes(id)),
						pool3: [...standard.pool3],
						pool5: standard.pool5.filter(
							id => next.items[id]?.kind === kind
						),
						start,
						end,
						source: "HoYoLAB get_act_calender",
						...(kind === "character"
							? { nonUpChoices: nonUpChoices(pool.version) }
							: {})
					};
					if (standard.inheritedFrom)
						banner.inheritedFrom = standard.inheritedFrom;
					else delete banner.inheritedFrom;
					if (existing) Object.assign(existing, banner);
					else next.banners.push(banner);
				}
			}
		}
	}
	if (entries.length)
		next.sources = [
			...new Set([...next.sources, "HoYoLAB get_act_calender"])
		];
	next.warnings = [...new Set(next.warnings)];
	return next;
}

export function validateCatalog(catalog: SimCatalog): void {
	if (
		catalog.schema !== 2 ||
		!Number.isFinite(catalog.updatedAt) ||
		!catalog.banners.length
	)
		throw new Error("Invalid catalog");
	const seen = new Set<string>();
	for (const b of catalog.banners) {
		if (
			seen.has(b.id) ||
			b.id.length > 100 ||
			b.rules !== "v1" ||
			![
				"character",
				"lightcone",
				"standard",
				"beginner",
				"collab-character",
				"collab-lightcone"
			].includes(b.kind)
		)
			throw new Error(`Invalid banner: ${b.id}`);
		seen.add(b.id);
		if (
			(b.start !== null && !Number.isFinite(b.start)) ||
			(b.end !== null &&
				(!Number.isFinite(b.end) ||
					(b.start !== null && b.end <= b.start)))
		)
			throw new Error(`Invalid dates: ${b.id}`);
		for (const [ids, rarity] of [
			[b.pool5, 5],
			[b.pool4, 4],
			[b.pool3, 3],
			[b.up5, 5],
			[b.up4, 4],
			[b.nonUpChoices ?? [], 5]
		] as const) {
			if (!Array.isArray(ids) || new Set(ids).size !== ids.length)
				throw new Error(`Invalid membership: ${b.id}`);
			for (const id of ids) {
				const item = catalog.items[id];
				if (
					!item ||
					item.id !== id ||
					item.rarity !== rarity ||
					!item.names.tw ||
					!item.names.cn ||
					!item.names.en ||
					!item.portrait?.startsWith("https://")
				)
					throw new Error(`Invalid item ${id} in ${b.id}`);
			}
		}
		if (!b.pool5.length || !b.pool4.length || !b.pool3.length)
			throw new Error(`Empty pool: ${b.id}`);
		if (b.kind !== "standard" && b.kind !== "beginner" && !b.up5.length)
			throw new Error(`Missing UP: ${b.id}`);
	}
}

export function bannerLabel(
	b: SimBanner,
	catalog: SimCatalog,
	locale: SimLocale
): string {
	const special: Record<SimLocale, Record<string, string>> = {
		tw: { standard: "群星躍遷", beginner: "始發躍遷" },
		cn: { standard: "群星跃迁", beginner: "始发跃迁" },
		en: { standard: "Stellar Warp", beginner: "Departure Warp" }
	};
	return `${b.version} · ${special[locale][b.kind] ?? b.up5.map(id => catalog.items[id]?.names[locale] ?? id).join(" / ")}`;
}
export function isBannerAvailable(
	catalog: SimCatalog,
	banner: SimBanner
): boolean {
	const artworkReady = (b: SimBanner) =>
		[...b.up5, ...b.up4].every(
			id => catalog.items[id] && !catalog.items[id]!.artworkPending
		);
	if (!artworkReady(banner)) return false;
	if (banner.kind !== "lightcone" && banner.kind !== "collab-lightcone")
		return true;
	const characterKind =
		banner.kind === "lightcone" ? "character" : "collab-character";
	return (
		banner.up5.length > 0 &&
		banner.up5.every(coneId => {
			const characterId = LIGHT_CONE_CHARACTERS[coneId];
			return (
				Boolean(characterId) &&
				catalog.banners.some(
					b =>
						b.kind === characterKind &&
						b.version === banner.version &&
						b.phase === banner.phase &&
						b.up5.includes(characterId!) &&
						artworkReady(b)
				)
			);
		})
	);
}

export function availableBanners(
	catalog: SimCatalog,
	now = Date.now()
): SimBanner[] {
	return catalog.banners
		.filter(b => isBannerAvailable(catalog, b))
		.sort((a, b) => {
			const active = (x: SimBanner) =>
				x.start !== null &&
				x.start <= now &&
				(x.end === null || x.end > now)
					? 1
					: 0;
			return (
				active(b) - active(a) ||
				versionNumber(b.version) - versionNumber(a.version) ||
				b.phase - a.phase
			);
		});
}

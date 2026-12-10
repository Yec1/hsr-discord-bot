import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
	OFFICIAL_WARP_LABELS,
	OFFICIAL_WARP_POOL_ORDER,
	type OfficialWarpItem,
	type OfficialWarpPool,
	type OfficialWarpPoolCard,
	type OfficialWarpRecord,
	type OfficialWarpStore
} from "@/utilities/hsr/officialWarp.js";
import { getSharedImage } from "@/utilities/hsr/imageCache.js";
import { getSimAsset, validAssetUrl } from "@/utilities/hsr/simulator/assets.js";
import { loadStarRailRes } from "@/utilities/hsr/starRailRes.js";
import {
	OFFICIAL_WARP_CANVAS_COPY as COPY
} from "@/assets/languages/officialWarp.js";

export type OfficialWarpLocale = "tw" | "cn" | "en";
export type OfficialWarpView =
	| "overview"
	| OfficialWarpPool
	| `banner:${OfficialWarpPool}:${string}`;

export type OverviewEntry =
	| { kind: "record"; record: OfficialWarpRecord }
	| { kind: "pity"; count: number };

export interface OverviewSection {
	key: string;
	pool: OfficialWarpPool;
	card?: OfficialWarpPoolCard;
	current?: boolean;
	older?: boolean;
	continued: boolean;
	entries: OverviewEntry[];
}

export interface OfficialWarpStatistics {
	totalPulls: number;
	upRate: number | null;
	upWins: number;
	upAttempts: number;
	averageUp: number | null;
	averageFiveStar: number | null;
}

export interface OfficialWarpBannerMenuPage {
	cards: OfficialWarpPoolCard[];
	page: number;
	pageCount: number;
	hasPrevious: boolean;
	hasNext: boolean;
}

export interface OfficialWarpRenderResult {
	buffer: Buffer;
	page: number;
	pageCount: number;
}

const WIDTH = 1280;
const HEIGHT = 1040;
const OVERVIEW_RECORDS_PER_PAGE = 15;
const BANNER_RECORDS_PER_PAGE = 8;
const OFFICIAL_POOL_BG =
	"https://act.hoyolab.com/sr/event/gt-aio/gacha-records/bg.b456cad1.png";

for (const [file, family] of [
	["zh-tw.ttf", "OfficialWarpTW"],
	["YaHei.ttf", "OfficialWarpCN"]
] as const) {
	for (const path of [
		join(process.cwd(), "src/assets", file),
		join(process.cwd(), "dist/assets", file)
	]) {
		if (existsSync(path)) {
			GlobalFonts.registerFromPath(path, family);
			break;
		}
	}
}

const FONT = '"OfficialWarpTW", "OfficialWarpCN", sans-serif';
const ITEM_NAMES = new Map<OfficialWarpLocale, Map<string, string>>();

async function preloadItemNames(locale: OfficialWarpLocale): Promise<void> {
	if (ITEM_NAMES.get(locale)?.size || process.env.NODE_ENV === "test") return;
	try {
		const resources = await loadStarRailRes(locale);
		const names = ITEM_NAMES.get(locale) ?? new Map<string, string>();
		for (const source of [resources.characters, resources.lightCones]) {
			for (const [id, value] of Object.entries(source)) {
				if (value?.name) names.set(id, value.name);
			}
		}
		ITEM_NAMES.set(locale, names);
	} catch {
		// The renderer will use stable IDs instead of another language.
	}
}

function localizedItemName(
	item: OfficialWarpItem,
	locale: OfficialWarpLocale
): string {
	let names = ITEM_NAMES.get(locale);
	if (!names) {
		names = new Map();
		const dataLocale = { tw: "cht", cn: "cn", en: "en" }[locale];
		for (const file of ["characters.json", "light_cones.json"]) {
			try {
				const data = JSON.parse(
					readFileSync(
						join(
							process.cwd(),
							"src/assets/data/starrailres",
							dataLocale,
							file
						),
						"utf8"
					)
				) as Record<string, { name?: string }>;
				for (const [id, value] of Object.entries(data)) {
					if (value.name) names.set(id, value.name);
				}
			} catch {
				// Bundled names are optional; official data remains the fallback.
			}
		}
		ITEM_NAMES.set(locale, names);
	}
	return names.get(item.itemId) || (locale === "tw" ? item.name : item.itemId) || "—";
}

export function toOfficialWarpLocale(locale: string): OfficialWarpLocale {
	if (locale.toLowerCase().startsWith("zh-tw")) return "tw";
	if (locale.toLowerCase().startsWith("zh-cn")) return "cn";
	return "en";
}

function roundRect(
	ctx: any,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number
) {
	ctx.beginPath();
	ctx.roundRect(x, y, w, h, r);
}

function fitText(ctx: any, text: string, maxWidth: number): string {
	if (ctx.measureText(text).width <= maxWidth) return text;
	let value = text;
	while (value && ctx.measureText(`${value}…`).width > maxWidth) {
		value = value.slice(0, -1);
	}
	return `${value}…`;
}

function versionNumber(version: string): number {
	const parsed = Number(version.replace(/[^\d.]/g, ""));
	return Number.isFinite(parsed) ? parsed : 0;
}

export function formatPoolVersion(version: string): string {
	return version.replace(/^v/i, "").replace(/^(\d+\.\d+)\.0$/, "$1");
}

function sortedPoolCards(store: OfficialWarpStore): OfficialWarpPoolCard[] {
	return store.poolCards
		.map((card, index) => ({ card, index }))
		.sort(
			(a, b) =>
				versionNumber(b.card.version) - versionNumber(a.card.version) ||
				a.index - b.index
		)
		.map(value => value.card);
}

function recentPoolCards(store: OfficialWarpStore): OfficialWarpPoolCard[] {
	return sortedPoolCards(store).slice(0, 8);
}

function poolCards(
	store: OfficialWarpStore,
	pool: OfficialWarpPool
): OfficialWarpPoolCard[] {
	return sortedPoolCards(store).filter(card => card.pool === pool);
}

export function getOfficialWarpViewPool(
	view: OfficialWarpView
): OfficialWarpPool | null {
	if (view === "overview") return null;
	if (!view.startsWith("banner:")) return view as OfficialWarpPool;
	const pool = view.split(":", 3)[1] as OfficialWarpPool | undefined;
	return pool && OFFICIAL_WARP_POOL_ORDER.includes(pool) ? pool : null;
}

function bannerIdFromView(view: OfficialWarpView): string | null {
	if (!view.startsWith("banner:")) return null;
	return view.split(":").slice(2).join(":") || null;
}

export function getOfficialWarpBannerCard(
	store: OfficialWarpStore,
	view: OfficialWarpView
): OfficialWarpPoolCard | null {
	const pool = getOfficialWarpViewPool(view);
	const gachaId = bannerIdFromView(view);
	if (!pool || !gachaId) return null;
	return (
		store.poolCards.find(
			card => card.pool === pool && card.gachaId === gachaId
		) ?? null
	);
}

export function getOfficialWarpBannerMenuPage(
	store: OfficialWarpStore,
	pool: OfficialWarpPool,
	requestedPage: number
): OfficialWarpBannerMenuPage {
	const cards = poolCards(store, pool);
	if (cards.length <= 24) {
		return {
			cards,
			page: 1,
			pageCount: 1,
			hasPrevious: false,
			hasNext: false
		};
	}
	const pages: OfficialWarpPoolCard[][] = [cards.slice(0, 24)];
	let offset = 24;
	while (cards.length - offset > 24) {
		pages.push(cards.slice(offset, offset + 23));
		offset += 23;
	}
	pages.push(cards.slice(offset));
	const page = Math.min(Math.max(1, requestedPage), pages.length);
	return {
		cards: pages[page - 1]!,
		page,
		pageCount: pages.length,
		hasPrevious: page > 1,
		hasNext: page < pages.length
	};
}

function sectionHeight(recordCount: number, columns = 3): number {
	return 28 + Math.ceil(recordCount / columns) * 78;
}

function sectionListHeight(sections: OverviewSection[]): number {
	return sections.reduce(
		(sum, section) => sum + sectionHeight(section.entries.length),
		0
	);
}

function poolRecordGroups(
	store: OfficialWarpStore,
	pool: OfficialWarpPool
): OverviewSection[] {
	const state = store.pools[pool];
	const cards = poolCards(store, pool);
	if (!cards.length) {
		const entries: OverviewEntry[] = [
			...(state.currentPity > 0
				? [{ kind: "pity" as const, count: state.currentPity }]
				: []),
			...state.records.map(record => ({
				kind: "record" as const,
				record
			}))
		];
		return entries.length
			? [
					{
						key: `pool:${pool}`,
						pool,
						current: state.currentPity > 0,
						continued: false,
						entries
					}
				]
			: [];
	}

	const groups: OverviewSection[] = [];
	if (state.currentPity > 0) {
		groups.push({
			key: `card:${cards[0]!.gachaId}`,
			pool,
			card: cards[0]!,
			current: true,
			continued: false,
			entries: [{ kind: "pity", count: state.currentPity }]
		});
	}
	let cardIndex = 0;
	let boundary = cards[0]?.totalCount ?? 0;
	let position = state.currentPity;
	for (const record of state.records) {
		while (cardIndex < cards.length && position >= boundary) {
			cardIndex++;
			boundary += cards[cardIndex]?.totalCount ?? 0;
		}
		const card = cards[cardIndex];
		const key = card ? `card:${card.gachaId}` : `older:${pool}`;
		const previous = groups.at(-1);
		if (previous?.key === key) {
			previous.entries.push({ kind: "record", record });
		} else {
			groups.push({
				key,
				pool,
				...(card ? { card } : {}),
				...(card?.gachaId === cards[0]?.gachaId
					? { current: true }
					: {}),
				...(!card ? { older: true } : {}),
				continued: false,
				entries: [{ kind: "record", record }]
			});
		}
		position += record.gachaCount;
	}
	return groups;
}

function appendEntry(
	sections: OverviewSection[],
	section: OverviewSection,
	entry: OverviewEntry,
	continued: boolean
): OverviewSection[] {
	const result = sections.map(value => ({
		...value,
		entries: [...value.entries]
	}));
	const existing = result.find(value => value.key === section.key);
	if (existing) existing.entries.push(entry);
	else
		result.push({
			...section,
			continued,
			entries: [entry]
		});
	return result;
}

function sectionStream(groups: OverviewSection[]) {
	return groups.flatMap(section =>
		section.entries.map(entry => ({ section, entry }))
	);
}

function paginateSequentialSections(
	groups: OverviewSection[],
	maxHeight: number,
	maxEntries = OVERVIEW_RECORDS_PER_PAGE
): OverviewSection[][] {
	const stream = sectionStream(groups);
	const pages: OverviewSection[][] = [];
	const consumed = new Set<string>();
	let offset = 0;
	while (offset < stream.length) {
		const sections: OverviewSection[] = [];
		while (offset < stream.length && sections.length < maxEntries) {
			const candidate = stream[offset]!;
			const trial = appendEntry(
				sections,
				candidate.section,
				candidate.entry,
				consumed.has(candidate.section.key)
			);
			if (sectionListHeight(trial) > maxHeight && sections.length) break;
			sections.splice(0, sections.length, ...trial);
			offset++;
		}
		pages.push(sections);
		for (const section of sections) consumed.add(section.key);
	}
	return pages.length ? pages : [[]];
}

function paginateRoundRobinSections(
	store: OfficialWarpStore,
	maxHeight: number
): OverviewSection[][] {
	const streams = new Map(
		OFFICIAL_WARP_POOL_ORDER.map(pool => [
			pool,
			sectionStream(poolRecordGroups(store, pool))
		])
	);
	const offsets = new Map(OFFICIAL_WARP_POOL_ORDER.map(pool => [pool, 0]));
	const consumed = new Set<string>();
	const pages: OverviewSection[][] = [];
	const hasMore = () =>
		OFFICIAL_WARP_POOL_ORDER.some(
			pool => (offsets.get(pool) ?? 0) < (streams.get(pool)?.length ?? 0)
		);
	while (hasMore()) {
		let sections: OverviewSection[] = [];
		let entryCount = 0;
		while (entryCount < OVERVIEW_RECORDS_PER_PAGE) {
			let added = false;
			for (const pool of OFFICIAL_WARP_POOL_ORDER) {
				const stream = streams.get(pool)!;
				const offset = offsets.get(pool)!;
				const candidate = stream[offset];
				if (!candidate) continue;
				const trial = appendEntry(
					sections,
					candidate.section,
					candidate.entry,
					consumed.has(candidate.section.key)
				);
				if (sectionListHeight(trial) > maxHeight && sections.length)
					continue;
				sections = trial;
				offsets.set(pool, offset + 1);
				entryCount++;
				added = true;
				if (entryCount >= OVERVIEW_RECORDS_PER_PAGE) break;
			}
			if (!added) break;
		}
		if (!sections.length) break;
		pages.push(sections);
		for (const section of sections) consumed.add(section.key);
	}
	return pages.length ? pages : [[]];
}

function homeCards(store: OfficialWarpStore, view: OfficialWarpView) {
	if (view === "overview") return recentPoolCards(store);
	const pool = getOfficialWarpViewPool(view);
	return pool ? poolCards(store, pool).slice(0, 8) : [];
}

function homeRecordStart(store: OfficialWarpStore, view: OfficialWarpView) {
	const rows = Math.max(
		1,
		Math.ceil(Math.max(1, homeCards(store, view).length) / 4)
	);
	const cardsEnd = 112 + (rows - 1) * 132 + 116;
	const metricsY = cardsEnd + 22;
	return metricsY + 122;
}

export function paginateOverviewRecords(
	store: OfficialWarpStore
): OverviewSection[][] {
	return paginateRoundRobinSections(
		store,
		HEIGHT - homeRecordStart(store, "overview") - 36
	);
}

export function paginateOfficialWarpRecords(
	store: OfficialWarpStore,
	view: OfficialWarpView
): OverviewSection[][] {
	if (view === "overview") return paginateOverviewRecords(store);
	const pool = getOfficialWarpViewPool(view);
	if (!pool) return [[]];
	const groups = poolRecordGroups(store, pool);
	const card = getOfficialWarpBannerCard(store, view);
	if (card) {
		const selected = groups.find(
			section => section.card?.gachaId === card.gachaId
		);
		if (!selected) return [[]];
		return paginateSequentialSections(
			[selected],
			Number.POSITIVE_INFINITY,
			BANNER_RECORDS_PER_PAGE
		);
	}
	return paginateSequentialSections(
		groups,
		HEIGHT - homeRecordStart(store, view) - 36
	);
}

const LIMITED_POOLS = new Set<OfficialWarpPool>([
	"character",
	"lightCone",
	"collabCharacter",
	"collabLightCone"
]);

function upAttemptMap(store: OfficialWarpStore) {
	const result = new Map<string, { attempted: boolean; won: boolean }>();
	for (const pool of OFFICIAL_WARP_POOL_ORDER) {
		if (!LIMITED_POOLS.has(pool)) continue;
		let guaranteed = false;
		let oldest = true;
		for (const record of [...store.pools[pool].records].reverse()) {
			const key = `${pool}:${record.sourceId}`;
			if (!record.isUp) {
				result.set(key, { attempted: true, won: false });
				guaranteed = true;
			} else if (oldest || guaranteed) {
				result.set(key, { attempted: false, won: false });
				guaranteed = false;
			} else {
				result.set(key, { attempted: true, won: true });
			}
			oldest = false;
		}
	}
	return result;
}

function mean(values: number[]): number | null {
	return values.length
		? values.reduce((sum, value) => sum + value, 0) / values.length
		: null;
}

function upPullCosts(records: OfficialWarpRecord[]): number[] {
	const costs: number[] = [];
	let pulls = 0;
	for (const record of [...records].reverse()) {
		pulls += record.gachaCount;
		if (!record.isUp) continue;
		costs.push(pulls);
		pulls = 0;
	}
	return costs;
}

export function calculateOfficialWarpStatistics(
	store: OfficialWarpStore,
	view: OfficialWarpView
): OfficialWarpStatistics {
	const card = getOfficialWarpBannerCard(store, view);
	const pool = getOfficialWarpViewPool(view);
	const pools = pool
		? [pool]
		: OFFICIAL_WARP_POOL_ORDER.filter(value => value !== "standard");
	const records = card
		? (poolRecordGroups(store, card.pool)
				.find(section => section.card?.gachaId === card.gachaId)
				?.entries.flatMap(entry =>
					entry.kind === "record" ? [entry.record] : []
				) ?? [])
		: pools.flatMap(value => store.pools[value].records);
	const attempts = upAttemptMap(store);
	const eligible = records.flatMap(record =>
		pools.flatMap(value => {
			if (!store.pools[value].records.includes(record)) return [];
			const attempt = attempts.get(`${value}:${record.sourceId}`);
			return attempt?.attempted ? [attempt] : [];
		})
	);
	const upWins = eligible.filter(value => value.won).length;
	const totalPulls = card
		? card.totalCount
		: pools.reduce(
				(sum, value) =>
					sum +
					store.pools[value].currentPity +
					store.pools[value].records.reduce(
						(recordSum, record) => recordSum + record.gachaCount,
						0
					),
				0
			);
	const upCosts = card
		? upPullCosts(records)
		: pools.flatMap(value => upPullCosts(store.pools[value].records));
	return {
		totalPulls,
		upRate: eligible.length ? (upWins / eligible.length) * 100 : null,
		upWins,
		upAttempts: eligible.length,
		averageUp: mean(upCosts),
		averageFiveStar: mean(records.map(record => record.gachaCount))
	};
}

let poolBackground: Promise<any> | null = null;

// Official icon URLs are content-hashed and served with max-age=1y, so the
// simulator's on-disk asset cache can keep them across renders and restarts.
function loadImage(url: string): Promise<any> {
	if (url === OFFICIAL_POOL_BG) {
		poolBackground ??= getSharedImage(url).catch(() => {
			poolBackground = null;
			return null;
		});
		return poolBackground;
	}
	if (validAssetUrl(url)) return getSimAsset(url);
	return getSharedImage(url).catch(() => null);
}

async function loadImages(urls: string[]): Promise<Map<string, any>> {
	const values = [...new Set(urls.filter(Boolean))];
	const loaded = await Promise.all(
		values.map(async url => [url, await loadImage(url)] as const)
	);
	return new Map(loaded);
}

function drawFallbackPoolBackground(
	ctx: any,
	x: number,
	y: number,
	w: number,
	h: number
) {
	ctx.fillStyle = "#fbfaf7";
	ctx.fillRect(x, y, w, h);
	ctx.save();
	ctx.strokeStyle = "rgba(182, 163, 122, .13)";
	ctx.lineWidth = Math.max(1, h / 116);
	ctx.beginPath();
	ctx.arc(x + w * 0.34, y + h * 0.43, h * 0.31, 0, Math.PI * 2);
	ctx.arc(x + w * 0.34, y + h * 0.43, h * 0.2, 0, Math.PI * 2);
	ctx.stroke();
	ctx.restore();
}

function drawCover(
	ctx: any,
	image: any,
	x: number,
	y: number,
	w: number,
	h: number
) {
	if (!image) return;
	const scale = Math.max(w / image.width, h / image.height);
	const sw = w / scale;
	const sh = h / scale;
	ctx.drawImage(
		image,
		(image.width - sw) / 2,
		(image.height - sh) / 2,
		sw,
		sh,
		x,
		y,
		w,
		h
	);
}

interface PoolCardLike {
	version: string;
	poolName: string;
	totalCount: number;
	upCount: number;
	upItem?: OfficialWarpItem;
}

function drawPoolCard(
	ctx: any,
	card: PoolCardLike,
	x: number,
	y: number,
	w: number,
	h: number,
	images: Map<string, any>,
	locale: OfficialWarpLocale,
	narrowPortrait = false
) {
	const copy = COPY[locale];
	const scale = h / 116;
	const textScale = Math.min(scale, 1.35);
	ctx.save();
	roundRect(ctx, x, y, w, h, Math.max(2, 4 * scale));
	ctx.clip();
	const background = images.get(OFFICIAL_POOL_BG);
	if (background) ctx.drawImage(background, x, y, w, h);
	else drawFallbackPoolBackground(ctx, x, y, w, h);

	const portraitUrl = card.upItem?.bigIcon || card.upItem?.icon || "";
	const portrait = images.get(portraitUrl);
	const portraitW = narrowPortrait
		? Math.min(w * 0.23, h * 1.1)
		: Math.min(w * 0.46, h * 2.2);
	const portraitX = x + w - portraitW;
	if (portrait) {
		drawCover(
			ctx,
			portrait,
			portraitX,
			y - h * 0.08,
			portraitW,
			h * 1.16
		);
		const fadeStart = portraitX - h * 0.8;
		const fadeEnd = portraitX + h * 0.18;
		const fade = ctx.createLinearGradient(fadeStart, 0, fadeEnd, 0);
		fade.addColorStop(0, "rgba(251,250,247,1)");
		fade.addColorStop(1, "rgba(251,250,247,0)");
		ctx.fillStyle = fade;
		ctx.fillRect(fadeStart, y, fadeEnd - fadeStart, h);
	}

	const panelY = y + h * 0.32;
	const panelW = w * 0.59;
	const panelRadius = 8 * scale;
	ctx.beginPath();
	ctx.moveTo(x, panelY);
	ctx.lineTo(x + panelW, panelY);
	ctx.lineTo(x + panelW, y + h);
	ctx.lineTo(x + panelRadius, y + h);
	ctx.quadraticCurveTo(x, y + h, x, y + h - panelRadius);
	ctx.closePath();
	ctx.fillStyle = "rgba(251, 250, 247, .84)";
	ctx.fill();

	ctx.strokeStyle = "rgba(170, 147, 105, .35)";
	ctx.lineWidth = Math.max(1, scale);
	ctx.beginPath();
	const dividerX = portrait ? portraitX - 10 * scale : x + w * 0.57;
	ctx.moveTo(dividerX, y + h * 0.25);
	ctx.lineTo(dividerX, y + h * 0.76);
	ctx.stroke();

	if (card.version) {
		const version = formatPoolVersion(card.version);
		ctx.fillStyle = "#323232";
		ctx.fillRect(x + w - 42 * textScale, y, 42 * textScale, 18 * textScale);
		ctx.fillStyle = "#e5d5aa";
		ctx.font = `800 ${10 * textScale}px ${FONT}`;
		ctx.textAlign = "center";
		ctx.fillText(version, x + w - 21 * textScale, y + 13 * textScale);
	}

	ctx.font = `600 ${10 * textScale}px ${FONT}`;
	const tag = fitText(ctx, card.poolName || "—", w * 0.48);
	const tagWidth = Math.min(
		w * 0.5,
		ctx.measureText(tag).width + 10 * textScale
	);
	ctx.fillStyle = "#b3a58e";
	ctx.fillRect(
		x + 10 * textScale,
		y + 10 * textScale,
		tagWidth,
		16 * textScale
	);
	ctx.fillStyle = "#fff";
	ctx.textAlign = "left";
	ctx.fillText(tag, x + 14 * textScale, y + 21.5 * textScale);

	ctx.fillStyle = "#171717";
	ctx.font = `600 ${12 * textScale}px ${FONT}`;
	ctx.fillText(copy.total, x + 12 * scale, y + 53 * scale);
	ctx.font = `800 ${28 * textScale}px ${FONT}`;
	ctx.fillText(
		`${Math.min(9999, card.totalCount)} ${copy.pull}`,
		x + 12 * scale,
		y + 79 * scale
	);

	if (card.upCount > 0) {
		const iconSize = 26 * textScale;
		const icon = images.get(card.upItem?.icon || "");
		ctx.fillStyle = "#584e40";
		ctx.font = `700 ${14 * textScale}px ${FONT}`;
		const labelX = x + 12 * scale;
		ctx.fillText(copy.obtained, labelX, y + 104 * scale);
		const iconX =
			labelX + ctx.measureText(copy.obtained).width + 7 * textScale;
		if (icon)
			drawCover(ctx, icon, iconX, y + 81 * scale, iconSize, iconSize);
		ctx.fillText(
			`×${card.upCount}`,
			iconX + iconSize + 6 * textScale,
			y + 104 * scale
		);
	}
	ctx.restore();

	ctx.strokeStyle = "rgba(97, 81, 53, .18)";
	ctx.lineWidth = 1;
	roundRect(ctx, x, y, w, h, Math.max(2, 4 * scale));
	ctx.stroke();
}

function pityMax(pool: OfficialWarpPool): number {
	if (pool === "lightCone" || pool === "collabLightCone") return 80;
	if (pool === "newbie") return 50;
	return 90;
}

function drawItemIcon(
	ctx: any,
	item: OfficialWarpItem,
	x: number,
	y: number,
	size: number,
	images: Map<string, any>
) {
	const gradient = ctx.createLinearGradient(x, y, x, y + size);
	gradient.addColorStop(0, "#70553c");
	gradient.addColorStop(1, "#d4a45f");
	ctx.fillStyle = gradient;
	roundRect(ctx, x, y, size, size, 5);
	ctx.fill();
	ctx.save();
	roundRect(ctx, x + 2, y + 2, size - 4, size - 4, 4);
	ctx.clip();
	drawCover(ctx, images.get(item.icon), x + 2, y + 2, size - 4, size - 4);
	ctx.restore();
}

function drawRecord(
	ctx: any,
	record: OfficialWarpRecord,
	pool: OfficialWarpPool,
	x: number,
	y: number,
	w: number,
	images: Map<string, any>,
	locale: OfficialWarpLocale,
	scale = 1.28
) {
	const copy = COPY[locale];
	const max = pityMax(pool);
	drawItemIcon(ctx, record.item, x, y + 4 * scale, 56 * scale, images);
	ctx.textAlign = "left";
	ctx.fillStyle = "#25211c";
	ctx.font = `600 ${20 * scale}px ${FONT}`;
	const name = fitText(
		ctx,
		localizedItemName(record.item, locale),
		w - 190 * scale
	);
	ctx.fillText(name, x + 70 * scale, y + 25 * scale);
	if (record.isUp) {
		const nameWidth = ctx.measureText(name).width;
		ctx.fillStyle = "#b28a42";
		roundRect(
			ctx,
			x + 76 * scale + nameWidth,
			y + 8 * scale,
			34 * scale,
			19 * scale,
			3 * scale
		);
		ctx.fill();
		ctx.fillStyle = "#fff";
		ctx.font = `700 ${11 * scale}px ${FONT}`;
		ctx.textAlign = "center";
		ctx.fillText("UP", x + 93 * scale + nameWidth, y + 21.5 * scale);
	}

	ctx.textAlign = "right";
	ctx.fillStyle = "#e8952f";
	ctx.font = `800 ${30 * scale}px ${FONT}`;
	ctx.fillText(`${record.gachaCount}`, x + w - 32 * scale, y + 30 * scale);
	ctx.fillStyle = "#766e64";
	ctx.font = `500 ${13 * scale}px ${FONT}`;
	ctx.fillText(copy.pull, x + w, y + 29 * scale);

	const trackX = x + 70 * scale;
	const trackY = y + 45 * scale;
	const trackW = w - 70 * scale;
	ctx.fillStyle = "#e3ded6";
	roundRect(ctx, trackX, trackY, trackW, 8 * scale, 4 * scale);
	ctx.fill();
	ctx.fillStyle = "#f29e38";
	roundRect(
		ctx,
		trackX,
		trackY,
		Math.max(
			12 * scale,
			Math.min(trackW, (record.gachaCount / max) * trackW)
		),
		8 * scale,
		4 * scale
	);
	ctx.fill();
	ctx.fillStyle = "#978e83";
	ctx.font = `500 ${11 * scale}px ${FONT}`;
	ctx.textAlign = "right";
	ctx.fillText(`/ ${max}`, x + w, y + 69 * scale);
	ctx.strokeStyle = "rgba(66, 55, 42, .1)";
	ctx.beginPath();
	ctx.moveTo(x, y + 73 * scale);
	ctx.lineTo(x + w, y + 73 * scale);
	ctx.stroke();
}

function drawPityRecord(
	ctx: any,
	count: number,
	pool: OfficialWarpPool,
	x: number,
	y: number,
	w: number,
	locale: OfficialWarpLocale,
	scale = 1
) {
	const copy = COPY[locale];
	const max = pityMax(pool);
	const gradient = ctx.createLinearGradient(
		x,
		y + 4 * scale,
		x,
		y + 60 * scale
	);
	gradient.addColorStop(0, "#77756d");
	gradient.addColorStop(1, "#b9b5aa");
	ctx.fillStyle = gradient;
	roundRect(ctx, x, y + 4 * scale, 56 * scale, 56 * scale, 5 * scale);
	ctx.fill();
	ctx.fillStyle = "rgba(255,255,255,.92)";
	ctx.font = `700 ${30 * scale}px ${FONT}`;
	ctx.textAlign = "center";
	ctx.fillText("?", x + 28 * scale, y + 42 * scale);

	ctx.textAlign = "left";
	ctx.fillStyle = "#25211c";
	ctx.font = `700 ${20 * scale}px ${FONT}`;
	ctx.fillText(copy.warped, x + 70 * scale, y + 25 * scale);
	ctx.fillStyle = "#e8952f";
	ctx.font = `800 ${30 * scale}px ${FONT}`;
	ctx.fillText(`${count}`, x + 70 * scale, y + 57 * scale);
	const countWidth = ctx.measureText(`${count}`).width;
	ctx.fillStyle = "#766e64";
	ctx.font = `500 ${13 * scale}px ${FONT}`;
	ctx.fillText(copy.pull, x + 76 * scale + countWidth, y + 56 * scale);

	const trackX = x + 140 * scale;
	const trackY = y + 45 * scale;
	const trackW = w - 140 * scale;
	ctx.fillStyle = "#e3ded6";
	roundRect(ctx, trackX, trackY, trackW, 8 * scale, 4 * scale);
	ctx.fill();
	ctx.fillStyle = "#f29e38";
	roundRect(
		ctx,
		trackX,
		trackY,
		Math.max(12 * scale, Math.min(trackW, (count / max) * trackW)),
		8 * scale,
		4 * scale
	);
	ctx.fill();
	ctx.fillStyle = "#978e83";
	ctx.font = `500 ${11 * scale}px ${FONT}`;
	ctx.textAlign = "right";
	ctx.fillText(`/ ${max}`, x + w, y + 69 * scale);
	ctx.strokeStyle = "rgba(66, 55, 42, .1)";
	ctx.beginPath();
	ctx.moveTo(x, y + 73 * scale);
	ctx.lineTo(x + w, y + 73 * scale);
	ctx.stroke();
}

function drawHeader(
	ctx: any,
	store: OfficialWarpStore,
	uid: string,
	nickname: string | null,
	locale: OfficialWarpLocale,
	stale: boolean,
	statistics: OfficialWarpStatistics
) {
	const copy = COPY[locale];
	const gradient = ctx.createLinearGradient(0, 0, WIDTH, 72);
	gradient.addColorStop(0, "#241d1a");
	gradient.addColorStop(1, "#121618");
	ctx.fillStyle = gradient;
	ctx.fillRect(0, 0, WIDTH, 72);
	ctx.fillStyle = "#f4e7c6";
	ctx.font = `700 25px ${FONT}`;
	ctx.textAlign = "left";
	ctx.fillText(copy.title, 40, 31);
	const titleWidth = ctx.measureText(copy.title).width;
	ctx.fillStyle = stale ? "#efb45f" : "#bfb7aa";
	ctx.font = `500 11px ${FONT}`;
	ctx.fillText(
		`${copy.delay}${stale ? " · CACHE" : ""}`,
		40,
		54
	);
	const values = statisticValues(statistics, copy);
	const startX = Math.max(330, 40 + titleWidth + 28);
	const columnWidth = (930 - startX) / values.length;
	for (let index = 0; index < values.length; index++) {
		const item = values[index]!;
		const x = startX + index * columnWidth;
		ctx.fillStyle = "#9f978a";
		ctx.font = `600 11px ${FONT}`;
		ctx.fillText(fitText(ctx, item.label, columnWidth - 12), x, 25);
		ctx.fillStyle = "#f4e7c6";
		ctx.font = `800 18px ${FONT}`;
		ctx.fillText(
			fitText(ctx, item.value, columnWidth - 12),
			x,
			50
		);
	}
	ctx.textAlign = "right";
	ctx.fillStyle = "#e8dfcf";
	ctx.font = `600 18px ${FONT}`;
	ctx.fillText(`${nickname || "Trailblazer"} · UID ${uid}`, WIDTH - 40, 29);
	ctx.fillStyle = "#aaa398";
	ctx.font = `500 13px ${FONT}`;
	ctx.fillText(
		`${copy.lastSync} ${new Date(store.lastFullSyncAt).toLocaleString(locale === "en" ? "en-US" : locale === "cn" ? "zh-CN" : "zh-TW")}`,
		WIDTH - 40,
		53
	);
}

function formatAverage(
	value: number | null,
	copy: (typeof COPY)[OfficialWarpLocale]
) {
	return value === null ? "—" : `${value.toFixed(1)} ${copy.pull}`;
}

function statisticValues(
	statistics: OfficialWarpStatistics,
	copy: (typeof COPY)[OfficialWarpLocale]
) {
	return [
		{
			label: copy.totalPulls,
			value: `${statistics.totalPulls} ${copy.pull}`,
			note: ""
		},
		{
			label: copy.upRate,
			value:
				statistics.upRate === null
					? "—"
					: `${statistics.upRate.toFixed(1)}%`,
			note: statistics.upAttempts
				? `${statistics.upWins} / ${statistics.upAttempts}`
				: ""
		},
		{
			label: copy.averageUp,
			value: formatAverage(statistics.averageUp, copy),
			note: ""
		},
		{
			label: copy.averageFive,
			value: formatAverage(statistics.averageFiveStar, copy),
			note: ""
		}
	];
}

function drawStatistics(
	ctx: any,
	statistics: OfficialWarpStatistics,
	y: number,
	locale: OfficialWarpLocale
) {
	const copy = COPY[locale];
	ctx.fillStyle = "rgba(235, 230, 221, .7)";
	roundRect(ctx, 40, y, WIDTH - 80, 70, 7);
	ctx.fill();
	const values = statisticValues(statistics, copy);
	for (let index = 0; index < values.length; index++) {
		const item = values[index]!;
		const x = 64 + index * 300;
		if (index > 0) {
			ctx.strokeStyle = "rgba(94, 76, 51, .13)";
			ctx.beginPath();
			ctx.moveTo(x - 24, y + 14);
			ctx.lineTo(x - 24, y + 56);
			ctx.stroke();
		}
		ctx.fillStyle = "#7c7267";
		ctx.font = `600 14px ${FONT}`;
		ctx.textAlign = "left";
		ctx.fillText(item.label, x, y + 22);
		ctx.fillStyle = "#27231f";
		ctx.font = `800 25px ${FONT}`;
		ctx.fillText(item.value, x, y + 53);
		if (item.note) {
			ctx.fillStyle = "#91877c";
			ctx.font = `600 12px ${FONT}`;
			ctx.textAlign = "right";
			ctx.fillText(item.note, x + 260, y + 52);
		}
	}
}

function drawBannerStatistics(
	ctx: any,
	statistics: OfficialWarpStatistics,
	locale: OfficialWarpLocale
) {
	const values = statisticValues(statistics, COPY[locale]).slice(1);
	for (let index = 0; index < values.length; index++) {
		const item = values[index]!;
		const x = 310 + index * 255;
		ctx.strokeStyle = "rgba(94, 76, 51, .13)";
		ctx.beginPath();
		ctx.moveTo(x - 25, 135);
		ctx.lineTo(x - 25, 190);
		ctx.stroke();
		ctx.fillStyle = "#7c7267";
		ctx.font = `600 13px ${FONT}`;
		ctx.textAlign = "left";
		ctx.fillText(item.label, x, 151);
		ctx.fillStyle = "#27231f";
		ctx.font = `800 23px ${FONT}`;
		ctx.fillText(item.value, x, 181);
		if (item.note) {
			ctx.fillStyle = "#91877c";
			ctx.font = `500 11px ${FONT}`;
			ctx.fillText(item.note, x + 105, 180);
		}
	}
}

function sectionLabel(section: OverviewSection, locale: OfficialWarpLocale) {
	const copy = COPY[locale];
	if (section.card) {
		return `${formatPoolVersion(section.card.version)} · ${OFFICIAL_WARP_LABELS[locale][section.card.pool]} · ${section.card.totalCount} ${copy.pull}`;
	}
	return `${OFFICIAL_WARP_LABELS[locale][section.pool]}${section.older ? ` · ${copy.older}` : ""}`;
}

function drawCompactSections(
	ctx: any,
	sections: OverviewSection[],
	y: number,
	images: Map<string, any>,
	locale: OfficialWarpLocale
) {
	const copy = COPY[locale];
	if (!sections.length) {
		ctx.fillStyle = "#9b9388";
		ctx.font = `500 22px ${FONT}`;
		ctx.fillText(copy.empty, 40, y + 40);
		return;
	}
	for (const section of sections) {
		ctx.fillStyle = "#b28a42";
		roundRect(ctx, 40, y + 4, 3, 17, 2);
		ctx.fill();
		ctx.fillStyle = "#6d5b40";
		ctx.font = `700 17px ${FONT}`;
		ctx.textAlign = "left";
		ctx.fillText(
			`${sectionLabel(section, locale)}${section.continued ? ` · ${copy.continued}` : ""}`,
			51,
			y + 18
		);
		y += 28;
		for (let index = 0; index < section.entries.length; index++) {
			const row = Math.floor(index / 3);
			const column = index % 3;
			const entry = section.entries[index]!;
			const x = 40 + column * 410;
			const rowY = y + row * 78;
			if (entry.kind === "pity") {
				drawPityRecord(
					ctx,
					entry.count,
					section.pool,
					x,
					rowY,
					380,
					locale
				);
			} else {
				drawRecord(
					ctx,
					entry.record,
					section.pool,
					x,
					rowY,
					380,
					images,
					locale,
					1
				);
			}
		}
		y += Math.ceil(section.entries.length / 3) * 78;
	}
}

function genericPoolCard(
	store: OfficialWarpStore,
	pool: OfficialWarpPool,
	locale: OfficialWarpLocale
): PoolCardLike {
	const state = store.pools[pool];
	return {
		version: "",
		poolName: OFFICIAL_WARP_LABELS[locale][pool],
		totalCount:
			state.currentPity +
			state.records.reduce((sum, item) => sum + item.gachaCount, 0),
		upCount: state.records.filter(item => item.isUp).length,
		...((state.records.find(item => item.isUp)?.item ??
		state.records[0]?.item)
			? {
					upItem:
						state.records.find(item => item.isUp)?.item ??
						state.records[0]!.item
				}
			: {})
	};
}

function drawHome(
	ctx: any,
	store: OfficialWarpStore,
	view: "overview" | OfficialWarpPool,
	sections: OverviewSection[],
	images: Map<string, any>,
	locale: OfficialWarpLocale
) {
	const copy = COPY[locale];
	const pool = view === "overview" ? null : view;
	const officialCards = homeCards(store, view);
	const cards: PoolCardLike[] = officialCards.length
		? officialCards
		: pool
			? [genericPoolCard(store, pool, locale)]
			: [];
	ctx.fillStyle = "#2b2824";
	ctx.font = `600 22px ${FONT}`;
	ctx.textAlign = "left";
	ctx.fillText(
		pool
			? `${OFFICIAL_WARP_LABELS[locale][pool]} · ${copy.bannerRecords}`
			: copy.recentPools,
		40,
		102
	);
	for (let index = 0; index < cards.length; index++) {
		const x = 40 + (index % 4) * 305;
		const y = 112 + Math.floor(index / 4) * 132;
		drawPoolCard(ctx, cards[index]!, x, y, 285, 116, images, locale);
	}
	const rows = Math.max(1, Math.ceil(Math.max(1, cards.length) / 4));
	const cardsEnd = 112 + (rows - 1) * 132 + 116;
	const metricsY = cardsEnd + 22;
	if (view !== "overview") {
		drawStatistics(
			ctx,
			calculateOfficialWarpStatistics(store, view),
			metricsY,
			locale
		);
	}

	ctx.fillStyle = "#231f1b";
	ctx.font = `700 28px ${FONT}`;
	const recentY = metricsY + (view === "overview" ? 38 : 104);
	ctx.fillText(copy.recentFive, 40, recentY);
	ctx.strokeStyle = "rgba(94, 76, 51, .16)";
	ctx.beginPath();
	ctx.moveTo(190, recentY - 10);
	ctx.lineTo(WIDTH - 40, recentY - 10);
	ctx.stroke();
	drawCompactSections(ctx, sections, recentY + 18, images, locale);
}

function drawBanner(
	ctx: any,
	store: OfficialWarpStore,
	card: OfficialWarpPoolCard,
	sections: OverviewSection[],
	images: Map<string, any>,
	locale: OfficialWarpLocale
) {
	const copy = COPY[locale];
	drawPoolCard(ctx, card, 40, 96, WIDTH - 80, 116, images, locale, true);
	drawBannerStatistics(
		ctx,
		calculateOfficialWarpStatistics(
			store,
			`banner:${card.pool}:${card.gachaId}`
		),
		locale
	);
	ctx.fillStyle = "#231f1b";
	ctx.font = `700 28px ${FONT}`;
	ctx.textAlign = "left";
	ctx.fillText(copy.recentFive, 40, 258);
	ctx.strokeStyle = "rgba(94, 76, 51, .16)";
	ctx.beginPath();
	ctx.moveTo(190, 248);
	ctx.lineTo(WIDTH - 40, 248);
	ctx.stroke();
	const entries = sections.flatMap(section => section.entries);
	if (!entries.length) {
		ctx.fillStyle = "#9b9388";
		ctx.font = `500 22px ${FONT}`;
		ctx.fillText(copy.empty, 40, 312);
		return;
	}
	for (let index = 0; index < entries.length; index++) {
		const row = Math.floor(index / 2);
		const column = index % 2;
		const entry = entries[index]!;
		const x = 40 + column * 610;
		const y = 286 + row * 126;
		if (entry.kind === "pity") {
			drawPityRecord(
				ctx,
				entry.count,
				card.pool,
				x,
				y,
				590,
				locale,
				1.25
			);
		} else {
			drawRecord(
				ctx,
				entry.record,
				card.pool,
				x,
				y,
				590,
				images,
				locale,
				1.25
			);
		}
	}
}

export async function renderOfficialWarpCard(options: {
	store: OfficialWarpStore;
	uid: string;
	nickname: string | null;
	view: OfficialWarpView;
	page: number;
	locale: OfficialWarpLocale;
	stale?: boolean;
}): Promise<OfficialWarpRenderResult> {
	const { store, uid, nickname, view, locale } = options;
	await preloadItemNames(locale);
	const selectedCard = getOfficialWarpBannerCard(store, view);
	const selectedPool = getOfficialWarpViewPool(view);
	const effectiveView: OfficialWarpView =
		view.startsWith("banner:") && !selectedCard
			? (selectedPool ?? "overview")
			: view;
	const pages = paginateOfficialWarpRecords(store, effectiveView);
	const page = Math.min(Math.max(1, options.page), pages.length);
	const sections = pages[page - 1] ?? [];
	const visibleRecords = sections.flatMap(section =>
		section.entries.flatMap(entry =>
			entry.kind === "record" ? [entry.record] : []
		)
	);
	const visibleCards = selectedCard
		? [selectedCard]
		: homeCards(store, effectiveView);
	const fallbackCard =
		selectedPool && !visibleCards.length
			? genericPoolCard(store, selectedPool, locale)
			: null;
	const cardItems = visibleCards.flatMap(card =>
		card.upItem ? [card.upItem] : []
	);
	if (fallbackCard?.upItem) cardItems.push(fallbackCard.upItem);
	const urls = [
		...(process.env.NODE_ENV === "test" ? [] : [OFFICIAL_POOL_BG]),
		...cardItems.flatMap(item => [item.icon, item.bigIcon || ""]),
		...visibleRecords.map(record => record.item.icon)
	];
	const images = await loadImages(urls);
	const canvas = createCanvas(WIDTH, HEIGHT);
	const ctx = canvas.getContext("2d") as any;
	ctx.fillStyle = "#f7f5f1";
	ctx.fillRect(0, 0, WIDTH, HEIGHT);
	drawHeader(
		ctx,
		store,
		uid,
		nickname,
		locale,
		options.stale === true,
		calculateOfficialWarpStatistics(store, "overview")
	);
	if (selectedCard && effectiveView.startsWith("banner:")) {
		drawBanner(ctx, store, selectedCard, sections, images, locale);
	} else {
		drawHome(
			ctx,
			store,
			effectiveView as "overview" | OfficialWarpPool,
			sections,
			images,
			locale
		);
	}
	ctx.fillStyle = "#8b8378";
	ctx.font = `500 14px ${FONT}`;
	ctx.textAlign = "right";
	ctx.fillText(`${page} / ${pages.length}`, WIDTH - 40, HEIGHT - 18);
	return {
		buffer: canvas.toBuffer("image/webp"),
		page,
		pageCount: pages.length
	};
}

import {
	createCanvas,
	loadImage,
	GlobalFonts,
	type SKRSContext2D,
	type Image
} from "@napi-rs/canvas";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { getSimAsset, itemImage, mapLimited } from "../hsr/simulator/assets.js";
import { RES } from "../hsr/simulator/catalog.js";
import { LruCache } from "../hsr/lruCache.js";
import type {
	SimItem,
	SimPull,
	SimResult,
	SimLocale
} from "../hsr/simulator/types.js";

const ROOT = join(process.cwd(), "src/assets/image/simulator");
for (const [file, family] of [
	["zh-tw.ttf", "SimTW"],
	["YaHei.ttf", "SimCN"],
	["URW-DIN-Arabic-Medium.ttf", "SimDIN"]
]) {
	const path = join(process.cwd(), "src/assets", file!);
	if (existsSync(path)) GlobalFonts.registerFromPath(path, family!);
}
/**
 * Measured at half resolution from the 3840×2160, 2026-03-06 game capture:
 * https://www.hoyolab.com/article/44077802
 * Keep the 16:9 card plane; ultrawide screenshots cannot be scaled to these bounds.
 * Independent measured edges are in tests/fixtures/simulator/result-layout.json.
 */
export const GAME_RESULT_POSITIONS = [
	{ x: 250, y: 373 },
	{ x: 737, y: 235 },
	{ x: 1231, y: 147.5 },
	{ x: 178, y: 711.5 },
	{ x: 682, y: 594.5 },
	{ x: 1183, y: 478.5 },
	{ x: 1690.5, y: 361.5 },
	{ x: 606, y: 920.5 },
	{ x: 1101.5, y: 827.5 },
	{ x: 1590.5, y: 692.5 }
] as const;
export const GAME_RESULT_ANGLE = (-13 * Math.PI) / 180;
const paths: Record<string, string> = {
	Warrior: "destruction",
	Rogue: "the-hunt",
	Mage: "erudition",
	Shaman: "harmony",
	Warlock: "nihility",
	Knight: "preservation",
	Priest: "abundance",
	Memory: "remembrance",
	Elation: "elation",
	hunt: "the-hunt"
};
const elements: Record<string, string> = { Thunder: "lightning" };
const colors = { 3: "#729acb", 4: "#a78fcd", 5: "#d3ba75" };
const originals = new LruCache<string, Promise<Image | null>>(40);
function original(name: string): Promise<Image | null> {
	const cached = originals.get(name);
	if (cached) return cached;
	const path = join(ROOT, "original", `${name}.webp`);
	if (!existsSync(path)) {
		const missing = Promise.resolve(null);
		originals.set(name, missing);
		return missing;
	}
	const pending: Promise<Image | null> = loadImage(path).catch(() => {
		// a failed load is not cached; the next call retries
		if (originals.get(name) === pending) originals.delete(name);
		return null;
	});
	originals.set(name, pending);
	return pending;
}
function setFont(ctx: SKRSContext2D, size: number, locale: SimLocale): void {
	ctx.font = `${size}px ${locale === "en" ? "SimDIN" : locale === "cn" ? "SimCN" : "SimTW"}, sans-serif`;
}
async function pathImage(
	item: SimItem,
	offline: boolean
): Promise<Image | null> {
	return (
		(await original(
			`path-${paths[item.path] ?? item.path.toLowerCase()}`
		)) ?? (await getSimAsset(`${RES}icon/path/${item.path}.png`, offline))
	);
}
async function elementImage(
	item: SimItem,
	offline: boolean
): Promise<Image | null> {
	return (
		(await original(
			`elem-${elements[item.element] ?? item.element.toLowerCase()}`
		)) ??
		(await getSimAsset(`${RES}icon/element/${item.element}.png`, offline))
	);
}
async function drawStars(
	ctx: SKRSContext2D,
	count: number,
	x: number,
	y: number,
	size: number
): Promise<void> {
	const star = await original("star");
	if (!star) return;
	for (let i = 0; i < count; i++)
		ctx.drawImage(star, x + i * size, y, size, size);
}
/** Only new items use this compositor. Existing result cards are used unchanged. */
export async function composeOriginalResultCard(
	item: SimItem,
	offline = false
): Promise<Buffer> {
	const canvas = createCanvas(480, 251),
		ctx = canvas.getContext("2d");
	if (item.kind === "character") {
		const frame = await original(item.rarity === 5 ? "seele" : "march-7th");
		const crop = (
			{
				"1513": [580, 640, 650, 357],
				"1512": [600, 480, 650, 357]
			} as Record<string, number[]>
		)[item.id];
		const splash = crop ? await itemImage(item, offline) : null;
		const closeup =
			(await getSimAsset(
				`${RES}image/character_preview/${item.id}.png`,
				offline
			)) ??
			(item.preview ? await getSimAsset(item.preview, offline) : null);
		const image = closeup ?? (await itemImage(item, offline));
		if (!image) throw new Error(`Missing character artwork: ${item.id}`);
		ctx.fillStyle = item.rarity === 5 ? "#b8b7a2" : "#a7a3be";
		ctx.fillRect(0, 0, 480, 251);
		// Preserve the original border and its left-side decorative strip exactly.
		if (frame) {
			ctx.drawImage(frame, 0, 0, 35, 251, 0, 0, 35, 251);
			ctx.drawImage(frame, 0, 0, 480, 5, 0, 0, 480, 5);
			ctx.drawImage(frame, 0, 246, 480, 5, 0, 246, 480, 5);
			ctx.drawImage(frame, 475, 0, 5, 251, 475, 0, 5, 251);
		}
		ctx.save();
		ctx.beginPath();
		ctx.roundRect(35, 5, 439, 241, [30, 0, 28, 0]);
		ctx.clip();
		const gradient = ctx.createLinearGradient(35, 5, 474, 245);
		gradient.addColorStop(0, "#c5c8c9");
		gradient.addColorStop(1, colors[item.rarity]);
		ctx.fillStyle = gradient;
		ctx.fillRect(35, 5, 439, 241);
		if (image) {
			if (splash && crop) {
				ctx.drawImage(
					splash,
					crop[0]!,
					crop[1]!,
					crop[2]!,
					crop[3]!,
					35,
					5,
					439,
					241
				);
			} else if (closeup) {
				// Official preview artwork supplies the same face close-up used by the old cards.
				const scale = 480 / image.width;
				ctx.drawImage(
					image,
					35 - 20 + (item.crop?.x ?? 0),
					-70 + (item.crop?.y ?? 0),
					image.width * scale,
					image.height * scale
				);
			} else {
				const scale = Math.max(439 / image.width, 241 / image.height);
				ctx.drawImage(
					image,
					35 + (439 - image.width * scale) / 2,
					5 + (241 - image.height * scale) / 2,
					image.width * scale,
					image.height * scale
				);
			}
		}
		ctx.restore();
		const element = await elementImage(item, offline);
		if (element) ctx.drawImage(element, 48, 129, 75, 75);
		await drawStars(ctx, item.rarity, 50, 211, 25);
	} else {
		const bg = await original("warp-result");
		if (bg) ctx.drawImage(bg, 0, 0, 480, 251);
		const image = await itemImage(item, offline);
		if (!image) throw new Error(`Missing light cone artwork: ${item.id}`);
		const [back, front, path] = await Promise.all([
			original("glass-back"),
			original("glass-front"),
			pathImage(item, offline)
		]);
		ctx.save();
		ctx.translate(300, 148);
		ctx.rotate((8 * Math.PI) / 180);
		if (back) ctx.drawImage(back, -86, -123, 252, 359);
		if (image) ctx.drawImage(image, -103, -140, 252, 359);
		if (front) ctx.drawImage(front, -120, -157, 252, 359);
		ctx.restore();
		if (path) ctx.drawImage(path, 57, 58, 90, 90);
		await drawStars(ctx, item.rarity, 104 - item.rarity * 12, 145, 24);
		ctx.fillStyle = colors[item.rarity];
		ctx.fillRect(0, 245, 480, 6);
	}
	return canvas.toBuffer("image/webp");
}
async function resultCard(item: SimItem, offline: boolean): Promise<Image> {
	const existing = join(ROOT, "results", `${item.id}.webp`);
	if (existsSync(existing)) return loadImage(existing);
	return loadImage(await composeOriginalResultCard(item, offline));
}
interface ConversionReward {
	kind: "starlight" | "eidolon";
	rarity: 4 | 5;
	amount: number;
}
/** Present the persisted settlement; rendering must not recalculate ownership. */
export function conversionRewards(pull: SimPull): ConversionReward[] {
	if (pull.new || pull.item.kind !== "character") return [];
	const rewards: ConversionReward[] = [];
	if (pull.starlight > 0)
		rewards.push({ kind: "starlight", rarity: 5, amount: pull.starlight });
	if (pull.eidolon)
		rewards.push({
			kind: "eidolon",
			rarity: pull.item.rarity === 5 ? 5 : 4,
			amount: 1
		});
	return rewards;
}
const convertedText: Record<SimLocale, string> = {
	tw: "轉化",
	cn: "转化",
	en: "Converted to"
};
async function rewardImage(reward: ConversionReward): Promise<Image> {
	return loadImage(
		join(
			process.cwd(),
			"src/assets/image/warp",
			reward.kind === "starlight"
				? "undying-starlight.png"
				: `eidolon-${reward.rarity}star.png`
		)
	);
}
async function drawRewardTile(
	ctx: SKRSContext2D,
	reward: ConversionReward,
	x: number,
	y: number,
	quantity: boolean
): Promise<void> {
	// The game uses a 94px tile with one rounded corner. Starlight always has
	// a gold background, including conversions of four-star characters.
	const size = 94;
	ctx.save();
	ctx.beginPath();
	ctx.roundRect(x, y, size, size, [0, 24, 0, 0]);
	ctx.save();
	ctx.clip();
	const gradient = ctx.createLinearGradient(0, y, 0, y + size);
	gradient.addColorStop(0, reward.rarity === 5 ? "#916463" : "#35334c");
	gradient.addColorStop(1, reward.rarity === 5 ? "#c0a77e" : "#75649b");
	ctx.fillStyle = gradient;
	ctx.fillRect(x, y, size, size);
	// The number strip is behind the art, as in the in-game conversion tiles.
	if (quantity) {
		ctx.fillStyle = "#24221a9c";
		ctx.fillRect(x, y + 68, size, 26);
	}
	const image = await rewardImage(reward);
	if (reward.kind === "starlight")
		ctx.drawImage(image, x + 13, y + 13, 70, 70);
	else ctx.drawImage(image, x + 5, y + 4, 85, 85);
	ctx.restore();
	if (quantity) {
		ctx.strokeStyle = "#e3dfd6";
		ctx.lineWidth = 2;
		ctx.stroke();
		ctx.fillStyle = "#f2f0ea";
		ctx.textAlign = "center";
		setFont(ctx, 22, "en");
		ctx.fillText(String(reward.amount), x + size / 2, y + 87);
	}
	ctx.restore();
}
async function drawDuplicate(
	ctx: SKRSContext2D,
	pull: SimPull,
	locale: SimLocale
): Promise<void> {
	if (pull.new) {
		const mark = await original("new");
		if (mark) ctx.drawImage(mark, 140, -105.5);
		return;
	}
	const rewards = conversionRewards(pull);
	if (!rewards.length) return;
	for (const [index, reward] of rewards.entries())
		await drawRewardTile(ctx, reward, -218 + index * 108, 12.5, true);
	ctx.save();
	ctx.textAlign = "center";
	ctx.fillStyle = "#f3f1eb";
	setFont(ctx, 30, locale);
	ctx.fillText(convertedText[locale], 0, 161.5);
	ctx.restore();
}
async function drawSingleConversion(
	ctx: SKRSContext2D,
	pull: SimPull,
	locale: SimLocale
): Promise<void> {
	const rewards = conversionRewards(pull);
	const eidolon = rewards.find(reward => reward.kind === "eidolon");
	const starlight = rewards.find(reward => reward.kind === "starlight");
	const x = 1305;
	// 2025-11-10 game capture, right-anchored panels at 1080px height:
	// https://www.hoyolab.com/article/42265196
	if (eidolon) {
		ctx.fillStyle = "#252525";
		ctx.fillRect(x, 523, 615, 37);
		ctx.fillStyle = "#dfddd9";
		setFont(ctx, 30, locale);
		ctx.fillText(convertedText[locale], x + 22, 552);
		ctx.fillStyle = "#edecee";
		ctx.fillRect(x, 560, 615, 121);
		await drawRewardTile(ctx, eidolon, x + 22, 572, false);
		ctx.fillStyle = "#202027";
		ctx.fillText(
			locale === "en"
				? `${pull.item.names.en}'s Eidolon ×1`
				: `${pull.item.names[locale]}的星魂 ×1`,
			x + 140,
			631,
			455
		);
	}
	if (starlight) {
		ctx.fillStyle = "#edecee";
		ctx.fillRect(x, 716, 615, 121);
		await drawRewardTile(ctx, starlight, x + 22, 728, false);
		ctx.fillStyle = "#202027";
		setFont(ctx, 30, locale);
		ctx.fillText(
			locale === "en"
				? "Bonus drop:"
				: locale === "cn"
					? "额外获得："
					: "額外獲得：",
			x + 140,
			768
		);
		ctx.fillText(
			`${locale === "en" ? "Undying Starlight" : "未熄的星芒"} ×${starlight.amount}`,
			x + 140,
			802,
			455
		);
	}
}
async function single(
	ctx: SKRSContext2D,
	pull: SimPull,
	locale: SimLocale,
	offline: boolean
): Promise<void> {
	const local = join(ROOT, "splash", `${pull.item.id}.webp`);
	const image = existsSync(local)
		? await loadImage(local)
		: await itemImage(pull.item, offline);
	if (!image) throw new Error(`Missing single-pull artwork: ${pull.item.id}`);
	const path = await pathImage(pull.item, offline);
	const isCone = pull.item.kind === "lightcone";
	if (isCone) {
		const [back, front] = await Promise.all([
			original("glass-back"),
			original("glass-front")
		]);
		ctx.save();
		ctx.translate(970, 515);
		ctx.rotate((8 * Math.PI) / 180);
		if (back) ctx.drawImage(back, -172, -255, 334, 475);
		ctx.drawImage(image, -155, -240, 334, 475);
		if (front) ctx.drawImage(front, -137, -220, 334, 475);
		ctx.restore();
	} else {
		const scale = 1600 / Math.max(image.width, image.height);
		ctx.drawImage(
			image,
			960 - (image.width * scale) / 2,
			540 - (image.height * scale) / 2,
			image.width * scale,
			image.height * scale
		);
	}
	// In-game reveal label: element/path at the left, name above stars, path below.
	const x = 220,
		y = isCone ? 548 : 555;
	const shade = ctx.createLinearGradient(x - 50, 0, x + 560, 0);
	shade.addColorStop(0, "#00000000");
	shade.addColorStop(0.2, "#000000bb");
	shade.addColorStop(0.8, "#000000bb");
	shade.addColorStop(1, "#00000000");
	ctx.fillStyle = shade;
	ctx.fillRect(x - 50, y - 22, 620, 98);
	const symbol = isCone ? path : await elementImage(pull.item, offline);
	if (symbol) ctx.drawImage(symbol, x, y - 18, 88, 88);
	setFont(ctx, 34, locale);
	ctx.fillStyle = "#f5f3ed";
	const label = pull.item.names[locale];
	ctx.fillText(label, x + 100, y + 27, 455);
	await drawStars(ctx, pull.item.rarity, x + 100, y + 38, 24);
	if (pull.new) {
		const mark = await original("new");
		if (mark)
			ctx.drawImage(
				mark,
				x + 114 + Math.min(ctx.measureText(label).width, 455),
				y + 1,
				60,
				31
			);
	}
	if (isCone) {
		ctx.fillStyle = "#dfdedb";
		ctx.fillRect(x + 100, y - 63, 155, 28);
		ctx.fillStyle = "#181818";
		setFont(ctx, 24, locale);
		ctx.fillText(
			locale === "en" ? "Light Cone" : locale === "cn" ? "光锥" : "光錐",
			x + 106,
			y - 41
		);
	} else {
		const english = (paths[pull.item.path] ?? pull.item.path).replace(
			/-/g,
			" "
		);
		const names: Record<string, [string, string]> = {
			Warrior: ["毀滅", "毁灭"],
			Rogue: ["巡獵", "巡猎"],
			Mage: ["智識", "智识"],
			Shaman: ["同諧", "同谐"],
			Warlock: ["虛無", "虚无"],
			Knight: ["存護", "存护"],
			Priest: ["豐饒", "丰饶"],
			Memory: ["記憶", "记忆"],
			Elation: ["歡愉", "欢愉"]
		};
		ctx.fillStyle = "#00000080";
		ctx.fillRect(x + 100, y + 85, 200, 37);
		if (path) ctx.drawImage(path, x + 103, y + 84, 35, 35);
		ctx.fillStyle = "#f5f3ed";
		setFont(ctx, 27, locale);
		ctx.fillText(
			locale === "en"
				? english
				: (names[pull.item.path]?.[locale === "tw" ? 0 : 1] ?? english),
			x + 147,
			y + 113
		);
	}
	if (pull.item.kind === "character" && !pull.new) {
		await drawSingleConversion(ctx, pull, locale);
	} else if (pull.starlight > 0) {
		const icon = await loadImage(
			join(process.cwd(), "src/assets/image/warp/undying-starlight.png")
		);
		ctx.fillStyle = "#edecee";
		ctx.fillRect(1500, 768, 420, 96);
		ctx.fillStyle = "#967846";
		ctx.fillRect(1510, 778, 76, 76);
		ctx.drawImage(icon, 1512, 780, 72, 72);
		ctx.fillStyle = "#202027";
		setFont(ctx, 25, locale);
		ctx.fillText(
			locale === "en"
				? "Bonus drop:"
				: locale === "cn"
					? "额外获得："
					: "額外獲得：",
			1600,
			808
		);
		ctx.fillText(
			`${locale === "en" ? "Undying Starlight" : locale === "cn" ? "未熄的星芒" : "未熄的星芒"} ×${pull.starlight}`,
			1600,
			841,
			305
		);
	}
}
export async function renderSimulatorCard(
	result: SimResult,
	locale: SimLocale = "tw",
	offline = false
): Promise<Buffer> {
	const canvas = createCanvas(1920, 1080),
		ctx = canvas.getContext("2d");
	const background = await original("warp-result");
	if (!background) throw new Error("Original warp background missing");
	ctx.drawImage(background, 0, 0, 1920, 1080);
	if (result.pulls.length === 1)
		await single(ctx, result.pulls[0]!, locale, offline);
	else {
		const ring = await original("rings"),
			fiveBack = await original("five-back");
		if (ring) ctx.drawImage(ring, -200, -300, 550, 550);
		const cards = await mapLimited(result.pulls, pull =>
			resultCard(pull.item, offline)
		);
		for (const [index, pull] of result.pulls.entries()) {
			const position = GAME_RESULT_POSITIONS[index];
			if (!position) break;
			ctx.save();
			ctx.translate(position.x, position.y);
			ctx.rotate(GAME_RESULT_ANGLE);
			if (pull.item.rarity > 3) {
				ctx.shadowColor =
					pull.item.rarity === 5 ? "#ffbc3f" : "#ad67ff";
				ctx.shadowBlur = 30;
			}
			if (pull.item.rarity === 5 && fiveBack)
				ctx.drawImage(fiveBack, -240, -125.5);
			ctx.drawImage(cards[index]!, -240, -125.5, 480, 251);
			ctx.shadowBlur = 0;
			await drawDuplicate(ctx, pull, locale);
			ctx.restore();
		}
	}
	if (result.pulls.length > 1) {
		const icon = await original("icon-warp");
		if (icon) ctx.drawImage(icon, 44, 45, 42, 42);
		setFont(ctx, 28, locale);
		ctx.fillStyle = "#e6e4de";
		ctx.fillText(
			locale === "en"
				? "Warp Result"
				: locale === "cn"
					? "跃迁结果"
					: "躍遷結果",
			99,
			77
		);
		ctx.strokeStyle = "#eeede8";
		ctx.lineWidth = 3;
		for (const [a, b, c, d] of [
			[1845, 48, 1858, 61],
			[1867, 70, 1880, 83],
			[1845, 83, 1858, 70],
			[1867, 61, 1880, 48]
		]) {
			ctx.beginPath();
			ctx.moveTo(a!, b!);
			ctx.lineTo(c!, d!);
			ctx.stroke();
		}
	}

	return canvas.toBuffer("image/webp");
}

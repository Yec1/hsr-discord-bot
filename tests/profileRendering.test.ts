import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "@jest/globals";

// Load the real renderer without starting the bot, updating score files or contacting accounts.
jest.mock("@/index.js", () => ({ database: { get: jest.fn(), set: jest.fn() } }));
jest.mock("@/utilities/index.js", () => ({}));
jest.mock("@/utilities/hsr/selectmenu.js", () => ({}));
jest.mock("@/utilities/accountStore.js", () => ({}));
jest.mock("queue", () => ({ __esModule: true, default: class extends EventTarget {} }));
jest.mock("@/utilities/hsr/profileImageDownloads.js", () => ({ downloadCharacterPortrait: jest.fn(async () => undefined) }));
jest.mock("@/utilities/hsr/jsonManager.js", () => ({
	buildPathMap: async () => ({ 9: "elation" }),
	loadElementsData: async () => ({}),
	loadLightConeData: async () => require("../src/assets/data/light_cone_ranks.json")
}));
jest.mock("@/utilities/hsr/relics.js", () => ({ getRelicsScore: jest.fn(async () => null) }));
jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn(async (url: string) => {
	const fs = require("node:fs");
	const relative = url.split("/master/")[1];
	const local = relative && `previews/profile/assets/${relative}`;
	if (local && fs.existsSync(local)) return { data: fs.readFileSync(local) };
	// Offline tests use a neutral empty image; previews may supply downloaded public assets.
	const canvas = jest.requireActual("@napi-rs/canvas").createCanvas(64, 64);
	return { data: canvas.toBuffer("image/png") };
}) } }));

const mockTexts: Array<{ text: string; x: number; y: number; left: number; right: number; top: number; bottom: number; color: string; font: string }> = [];
const mockLockedEidolonIndexes: number[] = [];
jest.mock("@napi-rs/canvas", () => {
	const actual = jest.requireActual("@napi-rs/canvas");
	return { ...actual, createCanvas: (w: number, h: number) => {
		const canvas = actual.createCanvas(w, h);
		const ctx = canvas.getContext("2d");
		const originalFillRect = ctx.fillRect.bind(ctx);
		ctx.fillRect = (x: number, y: number, width: number, height: number, ...args: any[]) => {
			const fillStyle = String(ctx.fillStyle).replace(/\s/g, "");
			if (fillStyle === "rgba(0,0,0,0.55)" && width === 48 && height === 48 && y === 236 && x >= 111 && x <= 381 && (x - 111) % 54 === 0) {
				mockLockedEidolonIndexes.push(Math.round((x - 111) / 54));
			}
			return originalFillRect(x, y, width, height, ...args);
		};
		const original = ctx.fillText.bind(ctx);
		ctx.fillText = (text: string, x: number, y: number, ...args: any[]) => {
			const m = ctx.measureText(String(text));
			const left = x - (ctx.textAlign === "center" ? m.width / 2 : ctx.textAlign === "right" ? m.width : 0);
			mockTexts.push({ text: String(text), x, y, left, right: left + m.width,
				top: y - m.actualBoundingBoxAscent, bottom: y + m.actualBoundingBoxDescent, color: String(ctx.fillStyle), font: ctx.font });
			return original(text, x, y, ...args);
		};
		return canvas;
	} };
});

import { createCanvas, loadImage } from "@napi-rs/canvas";
import { drawCharacterImage, clearImageCache, saveLeaderboard } from "@/utilities/hsr/profile.js";
import { database } from "@/index.js";
import { getRelicsScore } from "@/utilities/hsr/relics.js";
import { createTranslator, type BotLocale } from "@/utilities/core/i18n.js";
import { makeProfileCardFixture } from "./fixtures/profile/card";

const player: any = { player: { nickname: "Preview", uid: "800000001", level: 70, avatar: { icon: "" } }, characters: [] };

async function render(locale: BotLocale, character: any, label: string, official = false) {
	mockTexts.length = 0;
	mockLockedEidolonIndexes.length = 0;
	const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
	const before = JSON.stringify(character);
	const buffer = await drawCharacterImage(createTranslator(locale), player, character, official, locale);
	expect(errorSpy).not.toHaveBeenCalled();
	errorSpy.mockRestore();
	expect(buffer).not.toBeNull();
	const img = await loadImage(buffer!);
	expect([img.width, img.height]).toEqual([1920, 1080]);
	expect(JSON.stringify(character)).toBe(before);
	expect(mockTexts.some(t => /StarRailScore|本地規則|本地规则|local rules|評分來源|评分来源/.test(t.text))).toBe(false);
	for (const t of mockTexts.filter(t => t.x >= 1210 && t.y < 760)) {
		const cardLeft = t.x < 1565 ? 1210 : 1565;
		expect(t.left).toBeGreaterThanOrEqual(cardLeft + 8);
		expect(t.right).toBeLessThanOrEqual(cardLeft + 327);
		expect(t.text).not.toMatch(/…|\.\.\./);
	}
	if (process.env.PROFILE_PREVIEW_DIR) {
		const dir = process.env.PROFILE_PREVIEW_DIR;
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, `${label}-${locale}.webp`), buffer!);
		const small = createCanvas(1280, 720);
		small.getContext("2d").drawImage(img, 0, 0, 1280, 720);
		writeFileSync(join(dir, `${label}-${locale}-1280.png`), small.toBuffer("image/png"));
	}
}

beforeEach(() => { jest.mocked(getRelicsScore).mockResolvedValue(null); clearImageCache(); });

afterEach(() => jest.restoreAllMocks());

describe("profile renderer regressions", () => {
	it.each([
		["E0", 0, [0, 1, 2, 3, 4, 5]],
		["E1", 1, [1, 2, 3, 4, 5]],
		["E6", 6, []],
		["missing rank", undefined, [0, 1, 2, 3, 4, 5]],
		["non-finite rank", Number.NaN, [0, 1, 2, 3, 4, 5]],
		["out-of-range rank", 7, [0, 1, 2, 3, 4, 5]]
	] as const)("locks correct Eidolon slots for %s", async (_label, rank, lockedIndexes) => {
		const character = makeProfileCardFixture("tw", "1502");
		character.rank = rank;

		await render("tw", character, `eidolon-${_label}`);

		expect(mockLockedEidolonIndexes).toEqual(lockedIndexes);
	});

	it("uses HoYoLAB per-eidolon unlock flags when aggregate rank disagrees", async () => {
		const character = makeProfileCardFixture("tw", "1502");
		character.rank = 6;
		character.ranks = Array.from({ length: 6 }, (_, i) => ({
			pos: 6 - i,
			is_unlocked: i === 5,
			icon: `icon/skill/1502_rank${6 - i}.png`
		}));

		await render("tw", character, "eidolon-e1-rank-mismatch");

		expect(mockLockedEidolonIndexes).toEqual([1, 2, 3, 4, 5]);
	});

	it("retains old leaderboard records when the new weights produce a lower score", async () => {
		const old = { "1503": { id: "1503", score: [{ uid: player.player.uid, nickname: "Old name", score: 550 }], stats: {} },
			"1001": { id: "1001", score: [{ uid: "800000002", score: 500 }] } };
		jest.mocked(database.get).mockResolvedValue(structuredClone(old));
		jest.mocked(database.set).mockResolvedValue(undefined);
		jest.mocked(getRelicsScore).mockResolvedValue({ isComplete: true, totalScore: "450.0", profileHash: "new weights" } as any);
		await saveLeaderboard({ ...player, characters: [makeProfileCardFixture("tw")] });
		const saved = jest.mocked(database.set).mock.calls.at(-1)![1] as any;
		expect(saved["1503"].score[0].score).toBe(550);
		expect(saved["1503"].score[0].nickname).toBe(player.player.nickname);
		expect(saved["1001"]).toEqual(old["1001"]);
	});

	it.each(["tw", "cn", "en"] as BotLocale[])("places the no-score message below Pearl's stats in %s", async locale => {
		await render(locale, makeProfileCardFixture(locale), "pearl");
		const tr = createTranslator(locale);
		const message = mockTexts.find(t => t.text === tr("RelicNoScore"))!;
		expect(message).toBeDefined();
		expect(message.x).toBe(275);
		expect(message.left).toBeGreaterThanOrEqual(50);
		expect(message.right).toBeLessThanOrEqual(500);
		const attributes = mockTexts.filter(t => t.x === 500 && t.y > 340 && t.y < message.y);
		expect(attributes.length).toBe(12);
		expect(Math.max(...attributes.map(t => t.bottom))).toBeLessThan(message.top);
		expect(mockTexts.some(t => t.text === "2566" && t.color.toLowerCase() === "#f3c96b")).toBe(true);
		expect(mockTexts.filter(t => t.x > 1210).some(t => /^\+[1-5]$/.test(t.text))).toBe(false);
	});

	it("fits long English attributes and a rating without source labels", async () => {
		const char = makeProfileCardFixture("en", "1003");
		for (const relic of [...char.relics, ...char.ornaments]) relic.icon = `https://raw.githubusercontent.com/Mar-7th/StarRailRes/master/${relic.icon}`;
		char.properties.push(...["Physical", "Fire", "Ice", "Thunder"].map(key => ({ name: `${key} DMG Boost`, icon: `icon/property/icon${key}AddedRatio.png`, final: "10.0%", base: "0", add: "0" })));
		char.ornaments[0].main_affix.name = "Imaginary DMG Boost";
		// Third-party values are deliberately unrelated to the cached effective set.
		jest.mocked(getRelicsScore).mockImplementation(async input => {
			input.relics![0]!.sub_affix![0]!.name = "scorer mutation";
			return { totalScore: "456.7", totalGrade: { grade: "SS", color: "#F29727" } } as any;
		});
		await render("en", char, "many-stats", true);
		const leftFooter = mockTexts.filter(t => t.x <= 500 && t.y > 900 && !t.text.includes("UID"));
		expect(leftFooter.length).toBeGreaterThan(0);
		expect(Math.max(...leftFooter.map(t => t.bottom))).toBeLessThan(1030);
		for (const text of leftFooter) { expect(text.left).toBeGreaterThanOrEqual(49); expect(text.right).toBeLessThanOrEqual(501); }
		expect(mockTexts.some(t => t.text === "scorer mutation")).toBe(false);
		const mainName = mockTexts.find(t => t.text === "Imag. DMG")!;
		const mainValue = mockTexts.find(t => t.x === 1530 && t.y === mainName.y)!;
		expect(mainName.font).toContain("22px");
		expect(mainName.right + 8).toBeLessThanOrEqual(mainValue.left);
	});

	it.each(["tw", "cn", "en"] as BotLocale[])("renders Pearl with synchronized scoring and readable equipment in %s", async locale => {
		const actual = jest.requireActual("@/utilities/hsr/relics.js") as typeof import("@/utilities/hsr/relics.js");
		actual.destroy();
		const char = makeProfileCardFixture(locale);
		const score = await actual.getRelicsScore(char);
		expect(score?.isComplete).toBe(true);
		jest.mocked(getRelicsScore).mockResolvedValue(score);
		await render(locale, char, "pearl-scored");
		const equipmentNames = mockTexts.filter(t => t.x >= 1210 && t.x < 1900 && t.y < 760 && !t.text.startsWith("+") && t.x !== 1360 && t.x !== 1715);
		for (const t of equipmentNames) expect(t.font).toMatch(/(?:20|22)px/);
		for (const cardLeft of [1210, 1565]) {
			for (const cardTop of [60, 300, 540]) {
				const mainName = mockTexts.find(t => t.x === cardLeft + 114 && t.y === cardTop + 44)!;
				const mainValue = mockTexts.find(t => t.x === cardLeft + 320 && t.y === cardTop + 44)!;
				expect(mainName).toBeDefined(); expect(mainValue).toBeDefined();
				expect(mainName.font).toContain("22px"); expect(mainValue.font).toContain("22px");
				expect(mainName.right + 8).toBeLessThanOrEqual(mainValue.left);
				for (let row = 0; row < 4; row++) {
					const baseline = cardTop + 106 + row * 32;
					const name = mockTexts.find(t => t.x === cardLeft + 45 && t.y === baseline)!;
					const value = mockTexts.find(t => t.x === cardLeft + 320 && t.y === baseline)!;
					expect(name).toBeDefined(); expect(value).toBeDefined();
					expect(name.right + 12).toBeLessThanOrEqual(value.left);
				}
			}
		}
	});

	it.each(["tw", "en"] as BotLocale[])("restores the original skill names, levels and trace layout in %s", async locale => {
		const char = makeProfileCardFixture(locale);
		char.skills.push(...["MemospriteSkill", "MemospriteTalent"].map((type, i) => ({
			id: `memo${i}`, type, point_type: 10, level: 6, icon: "icon/skill/1503_skill.png",
			type_text: locale === "en" ? ["Memosprite Skill", "Memosprite Talent"][i] : ["憶靈技", "憶靈天賦"][i]
		})));
		char.skills.push(...Array.from({ length: 13 }, (_, i) => ({ id: `trace${i}`, point_type: i < 3 ? 3 : 1, level: 1, icon: "icon/skill/1503_talent.png" })));
		await render(locale, char, "long-skills");
		const skillLabels = mockTexts.filter(t => t.x > 520 && t.x < 1200 && t.y === 906);
		expect(skillLabels).toHaveLength(6);
		for (const t of skillLabels) {
			expect(t.font).toMatch(/(?:15|16|17|18)px/);
			expect(t.bottom).toBeLessThan(920);
		}
		expect(mockTexts.filter(t => t.x > 520 && t.x < 1200 && t.y === 930)).toHaveLength(6);
	});

	it("keeps cached effective stats when the rating provider fails", async () => {
		jest.mocked(getRelicsScore).mockRejectedValue(new Error("provider offline"));
		jest.spyOn(console, "warn").mockImplementation(() => undefined);
		await render("tw", makeProfileCardFixture("tw"), "rating-offline");
		expect(mockTexts.some(t => t.text === "2566" && t.color.toLowerCase() === "#f3c96b")).toBe(true);
		expect(mockTexts.some(t => t.text === createTranslator("tw")("RelicNoScore"))).toBe(true);
	});

	it("renders pending rules and empty equipment without a misleading zero badge", async () => {
		const char = makeProfileCardFixture("tw", "9999");
		char.relics = []; char.ornaments = []; delete char.light_cone;
		await render("tw", char, "pending-empty");
		expect(mockTexts.some(t => t.text === createTranslator("tw")("profile_EffectiveStatsPending"))).toBe(true);
		expect(mockTexts.some(t => t.x === 468 && t.text === "0")).toBe(false);
	});
});

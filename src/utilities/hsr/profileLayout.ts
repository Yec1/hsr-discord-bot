import type { SKRSContext2D } from "@napi-rs/canvas";

/** Layout coordinates are in the 1920×1080 card's native pixels. */
export function getProfileLeftLayout(attributeCount: number, statCount: number) {
	const attributeTop = 340;
	const panelHeight = Math.max(80, 32 + Math.ceil(statCount / 2) * 30);
	const footerHeight = 50;
	const spacing = Math.min(45, (1020 - attributeTop - 20 - panelHeight - footerHeight) / Math.max(1, attributeCount));
	const attributeBottom = attributeTop + attributeCount * spacing + 12;
	const panelTop = attributeBottom + 12;
	const panelBottom = panelTop + panelHeight;
	return { attributeTop, spacing, attributeBottom, panelTop, panelBottom,
		scoreY: panelBottom + 34 };
}

/** Joy's bitmap has ~96% ink coverage vs ~60–74% in the other property assets. */
export function getPropertyIconBox(icon: string | undefined, x: number, y: number, size: number) {
	const isJoy = /(?:^|\/)icon(?:joy|elation(?:addedratio)?)\.png$/i.test(icon ?? "");
	const drawnSize = isJoy ? size * 2 / 3 : size;
	const inset = (size - drawnSize) / 2;
	return { x: x + inset, y: y + inset, size: drawnSize };
}

export function drawEnhancementBars(ctx: SKRSContext2D, count: number, right: number, top: number): void {
	const safeCount = Number.isFinite(count) ? Math.max(0, Math.min(5, Math.trunc(count))) : 0;
	const width = 14, gap = 3;
	for (let i = 0; i < safeCount; i++) {
		ctx.fillRect(right - width - i * (width + gap), top, width, 3);
	}
}

export function readableStatName(name: string, locale: string): string {
	if (locale !== "en") return name;
	return name.replace(/(?:Critical|CRIT) (?:Chance|Rate)/gi, "Crit Rate")
		.replace(/(?:Critical|CRIT) (?:Damage|DMG)/gi, "Crit DMG")
		.replace(/Energy (?:Regeneration|Regen)(?: Rate)?/gi, "Energy Regen")
		.replace(/Outgoing Healing Boost/gi, "Healing Boost")
		.replace(/(Physical|Fire|Ice|Lightning|Thunder|Wind|Quantum|Imaginary) DMG (?:Boost|Bonus)/gi, "$1 DMG")
		.replace(/Effect (?:Resistance|RES)/gi, "Effect RES")
		.replace(/Effect Hit Rate/gi, "Effect Hit");
}

/** Fixed main-stat labels leave room for the value beside the large relic art. */
export function readableMainStatName(name: string, locale: string): string {
	const readable = readableStatName(name, locale);
	if (locale !== "en") return readable.replace(/屬性|属性/g, "")
		.replace(/傷害(?:加成|提高)/g, "傷害").replace(/伤害(?:加成|提高)/g, "伤害");
	return readable.replace(/Energy Regen/gi, "ERR")
		.replace(/Healing (?:Bonus|Boost)/gi, "Healing")
		.replace(/Physical DMG/gi, "Phys. DMG")
		.replace(/Imaginary DMG/gi, "Imag. DMG")
		.replace(/Quantum DMG/gi, "Qua. DMG")
		.replace(/(?:Lightning|Thunder) DMG/gi, "Elec. DMG");
}

export function fitCanvasText(ctx: Pick<SKRSContext2D, "measureText">, text: string, width: number): string {
	if (ctx.measureText(text).width <= width) return text;
	const chars = Array.from(text);
	while (chars.length && ctx.measureText(`${chars.join("")}…`).width > width) chars.pop();
	return `${chars.join("")}…`;
}

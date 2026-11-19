import { load } from "cheerio";
import type { SimCatalog } from "./types.js";
export const SCHEDULE_URL = "https://bannerhistory.app/tw/hsr-pickup-history";
/** Read public rendered dates only. Never execute page scripts or infer pool members. */
export function applyPublicSchedule(
	catalog: SimCatalog,
	html: string
): SimCatalog {
	const next = structuredClone(catalog),
		$ = load(html);
	let matches = 0;
	for (const heading of $("h2").toArray()) {
		const version = $(heading)
			.text()
			.match(/^(\d+\.\d+)\s/)?.[1];
		if (!version) continue;
		const section = $(heading).parent().parent();
		for (const dates of section.find("dl").toArray()) {
			const dd = $(dates).find("dd").toArray();
			const parse = (index: number) => {
				const text = $(dd[index]).text();
				const date = text.match(/\d{4}-\d{2}-\d{2}/)?.[0],
					time = text.match(/\d{2}:\d{2}/)?.[0];
				return date && time
					? Date.parse(`${date}T${time}:00+08:00`)
					: null;
			};
			const start = parse(0),
				end = parse(1);
			if (!start) continue;
			const ids = $(dates)
				.parent()
				.find('img[src*="icon/character/"]')
				.toArray()
				.map(
					img =>
						$(img)
							.attr("src")
							?.match(/character\/(\d+)\.png/)?.[1]
				)
				.filter(Boolean);
			for (const banner of next.banners.filter(
				b =>
					b.version === version &&
					b.kind === "character" &&
					b.up5.some(id => ids.includes(id))
			)) {
				if (
					banner.source.startsWith("HoYoLAB") ||
					banner.start !== null
				)
					continue;
				banner.start = start;
				banner.end = end;
				matches++;
				// Character and light-cone phases in this source are paired.
				for (const cone of next.banners.filter(
					b =>
						b.version === version &&
						b.phase === banner.phase &&
						b.kind === "lightcone" &&
						b.start === null
				)) {
					cone.start = start;
					cone.end = end;
				}
			}
		}
	}
	if (!matches && !$("h2").text().includes("版本"))
		throw new Error("Public schedule format changed");
	next.sources = [...new Set([...next.sources, SCHEDULE_URL])];
	return next;
}

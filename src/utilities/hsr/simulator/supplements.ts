import type { SimCatalog, SimBanner, PoolKind } from "./types.js";
import { nonUpChoices, versionNumber } from "./catalog.js";

/** Reviewed additions missing from the source simulator. Sources listed per banner. */
export function supplementCatalog(catalog: SimCatalog): SimCatalog {
	const next = structuredClone(catalog);
	const base = next.banners.find(b => b.id === "4.3-standard");
	if (!base) throw new Error("Missing 4.3 baseline");
	for (const version of ["4.4", "4.5"]) {
		if (!next.banners.some(b => b.id === `${version}-standard`))
			next.banners.push({
				...structuredClone(base),
				id: `${version}-standard`,
				version
			});
	}
	const add = (
		version: string,
		phase: number,
		kind: PoolKind,
		up5: string[],
		up4: string[],
		start: string,
		end: string | null,
		selectable = false
	) => {
		const standard = next.banners.find(
			b => b.id === `${version}-standard`
		)!;
		const cone = kind.endsWith("lightcone");
		const banner: SimBanner = {
			...structuredClone(standard),
			id: `${version}-${phase}-${kind}-${up5.join("_")}`,
			version,
			phase,
			kind,
			group: kind,
			up5,
			up4,
			pool5: standard.pool5.filter(
				id =>
					next.items[id]?.kind === (cone ? "lightcone" : "character")
			),
			pool4: standard.pool4.filter(id => !up4.includes(id)),
			start: Date.parse(start),
			end: end ? Date.parse(end) : null,
			source:
				version === "4.4"
					? "https://www.taptap.cn/moment/833364232236959323"
					: "HoYoLAB get_act_calender",
			rules: "v1",
			...(selectable ? { selectable: true } : {}),
			...(!cone ? { nonUpChoices: nonUpChoices(version) } : {})
		};
		if (!next.banners.some(b => b.id === banner.id))
			next.banners.push(banner);
	};
	const char4 = ["1223", "1215", "1103"],
		cone4 = ["21045", "21019", "21006"];
	add(
		"4.4",
		1,
		"character",
		["1510"],
		char4,
		"2026-07-15T11:00:00+08:00",
		"2026-08-25T15:00:00+08:00"
	);
	add(
		"4.4",
		1,
		"lightcone",
		["23060"],
		cone4,
		"2026-07-15T11:00:00+08:00",
		"2026-08-25T15:00:00+08:00"
	);
	add(
		"4.4",
		1,
		"character",
		["1501", "1414", "1413"],
		char4,
		"2026-07-15T11:00:00+08:00",
		"2026-08-05T11:59:00+08:00",
		true
	);
	add(
		"4.4",
		1,
		"lightcone",
		["23053", "23051", "23049"],
		cone4,
		"2026-07-15T11:00:00+08:00",
		"2026-08-05T11:59:00+08:00",
		true
	);
	add(
		"4.4",
		2,
		"character",
		["1412", "1405", "1304"],
		char4,
		"2026-08-05T12:00:00+08:00",
		"2026-08-25T15:00:00+08:00",
		true
	);
	add(
		"4.4",
		2,
		"lightcone",
		["23048", "23041", "23023"],
		cone4,
		"2026-08-05T12:00:00+08:00",
		"2026-08-25T15:00:00+08:00",
		true
	);
	// Collaboration banners share pity only within the collaboration pool category.
	for (const [version, date, characters, cones] of [
		[
			"3.4",
			"2025-07-11T12:00:00+08:00",
			["1014", "1015"],
			["23045", "23046"]
		],
		[
			"4.4",
			"2026-07-24T12:00:00+08:00",
			["1508", "1509"],
			["23061", "23062"]
		]
	] as const) {
		for (const id of characters)
			add(version, 1, "collab-character", [id], [], date, null);
		for (const id of cones)
			add(version, 1, "collab-lightcone", [id], [], date, null);
	}
	// Historical collaboration pools remain selectable; current copies use today's
	// non-UP roster, without changing the historical release-time drop tables.
	for (const b of next.banners.filter(
		b => b.kind.startsWith("collab-") && b.version !== "4.5"
	)) {
		b.end ??= Date.parse(
			b.version === "3.4"
				? "2026-07-15T06:00:00+08:00"
				: "2026-08-26T06:00:00+08:00"
		);
		add("4.5", 0, b.kind, b.up5, [], "2026-08-26T11:00:00+08:00", null);
	}
	// Preserve the correct distinct pools; selectable reruns use the same pity group.
	for (const b of next.banners)
		if (b.kind === "character" && versionNumber(b.version) >= 302)
			b.nonUpChoices = nonUpChoices(b.version);
	return next;
}

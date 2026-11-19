import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadSeed } from "../utilities/hsr/simulator/update.js";
import { renderSimulatorCard } from "../utilities/canvas/simulatorCard.js";
import { emptyPool } from "../utilities/hsr/simulator/engine.js";
import type { SimResult, SimLocale } from "../utilities/hsr/simulator/types.js";
const catalog = loadSeed(),
	dir = join(process.cwd(), "previews/simulator");
mkdirSync(dir, { recursive: true });
const cases: {
	name: string;
	ids: string[];
	owned?: number[];
	locale?: SimLocale;
	version?: string;
	target?: string;
}[] = [
	{ name: "single-pearl", ids: ["1503"], version: "4.6", target: "1503" },
	{
		name: "ten-pearl",
		ids: [
			"20000",
			"1503",
			"20001",
			"1201",
			"20002",
			"1312",
			"20004",
			"20005",
			"1503",
			"1214"
		],
		version: "4.6",
		target: "1503"
	},
	{ name: "single-character", ids: ["1513"] },
	{ name: "single-lightcone", ids: ["23064"] },
	{ name: "single-duplicate-five", ids: ["1102"], owned: [2] },
	{ name: "single-duplicate-four", ids: ["1001"], owned: [2] },
	{ name: "single-overflow", ids: ["1102"], owned: [8] },
	{
		name: "ten-reference-2026",
		locale: "en",
		ids: [
			"20024",
			"1312",
			"20017",
			"20011",
			"1501",
			"1501",
			"20017",
			"20009",
			"20011",
			"20016"
		],
		owned: [1, 2, 3, 3, 1, 2, 4, 3, 4, 3]
	},
	{
		name: "ten-conversion-rewards",
		ids: [
			"20000",
			"1001",
			"20001",
			"1203",
			"1102",
			"1304",
			"20004",
			"20005",
			"20006",
			"1109"
		],
		owned: [3, 2, 3, 7, 2, 8, 3, 3, 3, 8]
	},
	{
		name: "ten-new-resources",
		ids: [
			"1512",
			"1513",
			"23064",
			"20000",
			"1109",
			"23063",
			"1513",
			"20009",
			"20004",
			"1210"
		]
	},
	{
		name: "ten-standard",
		ids: [
			"20000",
			"20002",
			"1109",
			"20011",
			"20008",
			"21014",
			"20001",
			"20013",
			"20006",
			"20004"
		]
	},
	{
		name: "ten-multiple-five",
		ids: [
			"20002",
			"1513",
			"21014",
			"20000",
			"1109",
			"1304",
			"1513",
			"20009",
			"20004",
			"1210"
		]
	}
];
const onlyIndex = process.argv.indexOf("--only");
const only = onlyIndex < 0 ? null : process.argv[onlyIndex + 1]?.split(",");
for (const fixture of cases.filter(c => !only || only.includes(c.name))) {
	const banner = catalog.banners.find(
		b =>
			b.version === (fixture.version ?? "4.5") &&
			b.up5.includes(
				fixture.target ??
					(fixture.name === "single-lightcone" ? "23064" : "1513")
			)
	)!;
	const result: SimResult = {
		requestId: fixture.name,
		banner,
		mode: "standard",
		state: { ...emptyPool(), pity5: 23 },
		createdAt: Date.now(),
		catalogUpdatedAt: catalog.updatedAt,
		pulls: []
	};
	const inventory = new Map<string, number>();
	for (const [i, id] of fixture.ids.entries()) {
		const item = catalog.items[id]!;
		const owned =
			fixture.owned?.[i] ??
			(inventory.has(id)
				? inventory.get(id)! + 1
				: i === 1 || fixture.ids.length === 1
					? 1
					: 3);
		inventory.set(id, owned);
		const character = item.kind === "character";
		result.pulls.push({
			item,
			new: owned === 1,
			owned,
			up: banner.up5.includes(id) || banner.up4.includes(id),
			pity: i + 1,
			starlight:
				item.rarity === 3 || (character && owned === 1)
					? 0
					: item.rarity === 5
						? character && owned > 7
							? 100
							: 40
						: character && owned > 7
							? 20
							: 8,
			eidolon: character && owned > 1 && owned <= 7
		});
	}
	const buffer = await renderSimulatorCard(
		result,
		fixture.locale ?? "tw",
		!process.argv.includes("--download")
	);
	writeFileSync(join(dir, `${fixture.name}.webp`), buffer);
	console.log(`${fixture.name}: ${buffer.length} bytes`);
}

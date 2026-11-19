/** Rebuild a reviewed bundled catalog without touching user or runtime databases. */
import { readFileSync, writeFileSync } from "node:fs";
import {
	buildCatalog,
	localResources,
	readAsset,
	applyOfficial,
	validateCatalog,
	type RawSource,
	type OfficialCache
} from "../utilities/hsr/simulator/catalog.js";
import { supplementCatalog } from "../utilities/hsr/simulator/supplements.js";
import { applyPublicSchedule } from "../utilities/hsr/simulator/schedule.js";
const resources = localResources();
const resourceDir = process.argv[2];
if (!resourceDir)
	throw new Error(
		"Usage: node --import tsx src/scripts/simulator-seed.ts <download directory> [schedule.html]"
	);
for (const locale of ["tw", "cn", "en"] as const)
	resources[locale].lightcones = {
		...JSON.parse(
			readFileSync(`${resourceDir}/hsr-lc-${locale}.json`, "utf8")
		),
		...resources[locale].lightcones
	};
let catalog = supplementCatalog(
	buildCatalog(readAsset<RawSource>("simulator/upstream.json"), resources)
);
if (process.argv[3])
	catalog = applyPublicSchedule(
		catalog,
		readFileSync(process.argv[3], "utf8")
	);
catalog = applyOfficial(
	catalog,
	readAsset<OfficialCache>("simulator/official-pools.json")
);
validateCatalog(catalog);
writeFileSync(
	"src/assets/data/simulator/catalog.json",
	JSON.stringify(catalog, null, 2) + "\n"
);
console.log(
	JSON.stringify(
		{
			items: Object.keys(catalog.items).length,
			banners: catalog.banners.length,
			warnings: catalog.warnings
		},
		null,
		2
	)
);

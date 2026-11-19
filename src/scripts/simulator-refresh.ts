/** Run the same updater used by Cluster 0 without logging into Discord. */
import { writeFileSync } from "node:fs";
import { simulatorStore } from "../utilities/hsr/simulator/store.js";
import {
	refreshCatalog,
	getCatalog
} from "../utilities/hsr/simulator/update.js";

const store = simulatorStore();
try {
	await refreshCatalog(store);
	const catalog = getCatalog(store);
	const status = store.getMeta<{
		error?: string | null;
		calendarUpdatedAt?: number | null;
	}>("refresh");
	const exportIndex = process.argv.indexOf("--export");
	if (exportIndex >= 0) {
		const path = process.argv[exportIndex + 1];
		if (!path || !status?.calendarUpdatedAt)
			throw new Error(
				"A successful official refresh and export path are required"
			);
		writeFileSync(path, JSON.stringify(catalog, null, 2) + "\n");
	}
	console.log(
		JSON.stringify(
			{
				status,
				items: Object.keys(catalog.items).length,
				banners: catalog.banners.length,
				upcoming: catalog.banners
					.filter(b => b.start !== null && b.start > Date.now())
					.map(b => ({
						id: b.id,
						names: b.up5.map(id => catalog.items[id]!.names.tw)
					}))
			},
			null,
			2
		)
	);
	if (status?.error) process.exitCode = 1;
} finally {
	store.close();
}

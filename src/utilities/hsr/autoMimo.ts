import { client, database } from "@/index.js";
import Logger from "@/utilities/core/logger.js";
import { getMimoStore, runAutoMimo } from "../mimo/runtime.js";
import { migrateLegacyMimo } from "../mimo/migration.js";

let migrated = false;
let running = false;

export default async function autoMimo(): Promise<void> {
	if (running) return;
	running = true;
	try {
		if (!migrated) {
			const count = await migrateLegacyMimo(
				database,
				getMimoStore(database)
			);
			if (count)
				new Logger("Mimo").info(
					`Imported ${count} existing account settings`
				);
			migrated = true;
		}
		await runAutoMimo(client, database);
	} catch {
		new Logger("Mimo").error(
			"Background check failed; will retry on the next tick"
		);
	} finally {
		running = false;
	}
}

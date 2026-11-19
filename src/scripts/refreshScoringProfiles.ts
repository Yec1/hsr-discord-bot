// Refresh the bundled offline seed for a release. Runtime updates write data/relic-scoring.json instead.
import { writeFile, rename, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createFribbelsSource } from "../utilities/hsr/scoringProfiles.js";

const provider = createFribbelsSource();
const snapshot = await provider.load(await provider.revision());
const path = "./src/assets/data/scoringProfiles.json";
const temp = `${path}.${randomUUID()}.tmp`;
try {
	await writeFile(temp, JSON.stringify(snapshot, null, 2) + "\n", { flag: "wx" });
	await rename(temp, path);
	console.info(`[Scoring] Bundled ${Object.keys(snapshot.characters).length} profiles from ${snapshot.revision}`);
} finally { await rm(temp, { force: true }); }

import { applyPublicSchedule, SCHEDULE_URL } from "./schedule.js";
import axios from "axios";
import { randomUUID } from "node:crypto";
import {
	readAsset,
	buildCatalog,
	applyOfficial,
	validateCatalog,
	RES,
	localResources,
	type RawSource,
	type Resources,
	type OfficialCache
} from "./catalog.js";
import {
	simulatorStore,
	readOfficialCache,
	type SimulatorStore
} from "./store.js";
import { prepareItemArtwork, mapLimited } from "./assets.js";
import { fetchOfficialCalendar } from "./calendar.js";
import type { SimCatalog, SimItem } from "./types.js";

export function loadSeed(): SimCatalog {
	const catalog = readAsset<SimCatalog>("simulator/catalog.json");
	validateCatalog(catalog);
	return catalog;
}
export function getCatalog(
	store: SimulatorStore = simulatorStore()
): SimCatalog {
	return store.getMeta<SimCatalog>("catalog") ?? loadSeed();
}
async function fetchJSON<T>(url: string): Promise<T> {
	const response = await axios.get<T>(url, {
		timeout: 15000,
		maxContentLength: 10 * 1024 * 1024,
		maxRedirects: 0
	});
	return response.data;
}
export async function fetchSource(): Promise<RawSource> {
	// Resolve a single commit so a deployment mid-fetch cannot produce a mixed snapshot.
	const info = await fetchJSON<{
		sha: string;
		tree: Array<{ path: string }>;
	}>(
		"https://api.github.com/repos/Mantan21/HSR-Warp-Simulator/git/trees/master?recursive=1"
	);
	if (!/^[a-f0-9]{40}$/.test(info.sha))
		throw new Error("Invalid source revision");
	const base = `https://raw.githubusercontent.com/Mantan21/HSR-Warp-Simulator/${info.sha}/src/lib/data/`;
	const files = info.tree.filter(x =>
		/^src\/lib\/data\/banners\/events\/\d\.\d+\.json$/.test(x.path)
	);
	if (!files.length || files.length > 200)
		throw new Error("Invalid source event list");
	const [characters, lightcones, banners] = await Promise.all([
		fetchJSON<{ data: RawSource["characters"] }>(base + "characters.json"),
		fetchJSON<{ data: RawSource["lightcones"] }>(base + "light-cones.json"),
		fetchJSON<{ banners: RawSource["banners"] }>(
			base + "banners/lists.json"
		)
	]);
	const events = await mapLimited(files, file =>
		fetchJSON<RawSource["events"][number]>(
			`https://raw.githubusercontent.com/Mantan21/HSR-Warp-Simulator/${info.sha}/${file.path}`
		)
	);
	return {
		characters: characters.data,
		lightcones: lightcones.data,
		banners: banners.banners,
		events
	};
}
export async function fetchResources(): Promise<Resources> {
	const resources = localResources();
	await mapLimited(["tw", "cn", "en"] as const, async locale => {
		const lang = locale === "tw" ? "cht" : locale;
		const [characters, lightcones] = await Promise.all([
			fetchJSON<Resources["tw"]["characters"]>(
				`${RES}index_new/${lang}/characters.json`
			),
			fetchJSON<Resources["tw"]["lightcones"]>(
				`${RES}index_new/${lang}/light_cones.json`
			)
		]);
		resources[locale] = {
			characters: { ...characters, ...resources[locale].characters },
			lightcones: { ...lightcones, ...resources[locale].lightcones }
		};
	});
	return resources;
}
export function mergeCatalog(
	previous: SimCatalog,
	incoming: SimCatalog
): SimCatalog {
	// Preserve all historical snapshots, including reviewed supplements newer than upstream.
	const merged = structuredClone(previous);
	merged.items = { ...previous.items, ...incoming.items };
	for (const b of incoming.banners) {
		const existing = merged.banners.find(
			x =>
				x.id === b.id ||
				(x.kind === b.kind &&
					x.version === b.version &&
					x.phase === b.phase &&
					[...x.up5].sort().join() === [...b.up5].sort().join())
		);
		if (!existing) {
			merged.banners.push(b);
		} else if (existing.inheritedFrom) {
			// A complete upstream roster upgrades the inherited roster in place.
			existing.pool5 = b.pool5;
			existing.pool4 = b.pool4;
			existing.pool3 = b.pool3;
			delete existing.inheritedFrom;
		}
	}
	merged.updatedAt = incoming.updatedAt;
	merged.sources = [...new Set([...previous.sources, ...incoming.sources])];
	merged.warnings = incoming.warnings;
	return merged;
}
export function nextRefresh(catalog: SimCatalog, now: number): number {
	const boundaries = catalog.banners
		.flatMap(b => [b.start, b.end])
		.filter((n): n is number => n !== null && n > now);
	return Math.min(now + 6 * 60 * 60 * 1000, ...boundaries);
}
export interface RefreshSources {
	source(): Promise<RawSource>;
	resources(): Promise<Resources>;
	schedule(): Promise<string>;
	calendar(): Promise<OfficialCache>;
	artwork(item: SimItem): Promise<boolean>;
}
const defaultSources: RefreshSources = {
	source: fetchSource,
	resources: fetchResources,
	calendar: fetchOfficialCalendar,
	artwork: prepareItemArtwork,
	schedule: async () =>
		(
			await axios.get<string>(SCHEDULE_URL, {
				timeout: 15000,
				maxContentLength: 5 * 1024 * 1024,
				maxRedirects: 0
			})
		).data
};
export async function refreshCatalog(
	store = simulatorStore(),
	sources: RefreshSources = defaultSources
): Promise<void> {
	const token = randomUUID();
	if (!store.lock("catalog-refresh", token, 30 * 60 * 1000)) return;
	try {
		const previous = getCatalog(store);
		const [raw, resources, schedule, official] = await Promise.allSettled([
			sources.source(),
			sources.resources(),
			sources.schedule(),
			sources.calendar()
		]);
		const errors = [raw, resources, schedule, official].flatMap((r, i) =>
			r.status === "rejected"
				? [
						`${["historical catalog", "resource index", "public schedule", "official calendar"][i]} unavailable`
					]
				: []
		);
		if (raw.status === "rejected" && official.status === "rejected")
			throw new Error(errors.join("; "));
		let candidate = structuredClone(previous);
		candidate.warnings = [];
		let importedHistorical = false;
		if (raw.status === "fulfilled") {
			try {
				const incoming = buildCatalog(
					raw.value,
					resources.status === "fulfilled"
						? resources.value
						: localResources()
				);
				validateCatalog(incoming);
				candidate = mergeCatalog(candidate, incoming);
				importedHistorical = true;
			} catch {
				errors.push("historical catalog format changed");
			}
		}
		if (!importedHistorical && official.status === "rejected")
			throw new Error(errors.join("; "));
		if (schedule.status === "fulfilled") {
			try {
				candidate = applyPublicSchedule(candidate, schedule.value);
			} catch {
				errors.push("public schedule format changed");
			}
		}
		const caches = [
			readAsset<OfficialCache>("simulator/official-pools.json"),
			readOfficialCache(),
			store.getMeta<OfficialCache>("official-calendar") ?? {},
			official.status === "fulfilled" ? official.value : {}
		];
		const combined = Object.fromEntries(
			caches.flatMap((cache, i) =>
				Object.entries(cache).map(([lang, entry]) => [
					`${i}:${lang}`,
					entry
				])
			)
		);
		candidate = applyOfficial(candidate, combined);
		const previousIds = new Set(previous.banners.map(b => b.id));
		const datedVersions = new Set(
			candidate.banners
				.filter(b => b.start !== null && b.start <= Date.now())
				.map(b => b.version)
		);
		candidate.banners = candidate.banners.filter(
			b =>
				previousIds.has(b.id) ||
				b.start !== null ||
				(b.kind === "standard" && datedVersions.has(b.version))
		);
		validateCatalog(candidate);
		// Preload announced banners as well as current ones. One missing future image
		// must not prevent other banners or official date corrections from updating.
		const upcoming = candidate.banners.filter(
			b => b.start !== null && (b.end === null || b.end > Date.now())
		);
		const ids = [...new Set(upcoming.flatMap(b => [...b.up5, ...b.up4]))];
		const loaded = await mapLimited(ids, async id => ({
			id,
			ready: await sources
				.artwork(candidate.items[id]!)
				.catch(() => false)
		}));
		const pendingArtwork = loaded.filter(x => !x.ready).map(x => x.id);
		for (const { id, ready } of loaded) {
			if (ready) delete candidate.items[id]!.artworkPending;
			else candidate.items[id]!.artworkPending = true;
		}
		if (pendingArtwork.length)
			candidate.warnings.push(
				`Awaiting full artwork: ${pendingArtwork.join(",")}`
			);
		candidate.updatedAt = Date.now();
		store.publish(candidate);
		if (official.status === "fulfilled")
			store.setMeta("official-calendar", official.value);
		store.setMeta("refresh", {
			lastSuccess: Date.now(),
			nextAttempt: Math.min(
				nextRefresh(candidate, Date.now()),
				errors.length || pendingArtwork.length
					? Date.now() + 15 * 60 * 1000
					: Infinity
			),
			error: errors.length ? errors.join("; ") : null,
			pendingArtwork,
			calendarUpdatedAt:
				official.status === "fulfilled" ? Date.now() : null,
			warnings: candidate.warnings
		});
	} catch (error) {
		store.setMeta("refresh", {
			...store.getMeta<object>("refresh"),
			nextAttempt: Date.now() + 15 * 60 * 1000,
			error: String(error)
		});
		console.error(
			"[Simulator] Catalog update retained previous snapshot:",
			String(error)
		);
	} finally {
		store.unlock("catalog-refresh", token);
	}
}
let timer: ReturnType<typeof setInterval> | null = null;
export function startSimulatorUpdates(keepAlive = false): void {
	if (timer) return;
	const tick = () => {
		const store = simulatorStore();
		const status = store.getMeta<{ nextAttempt: number }>("refresh");
		if (!status || status.nextAttempt <= Date.now())
			void refreshCatalog(store);
	};
	tick();
	timer = setInterval(tick, 60_000);
	if (!keepAlive) timer.unref();
}

/** Vendor the existing simulator's visual assets. No live-state changes. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import axios from "axios";
import { loadImage } from "@napi-rs/canvas";
import { mapLimited } from "../utilities/hsr/simulator/assets.js";
import type { SimCatalog } from "../utilities/hsr/simulator/types.js";
const root = join(process.cwd(), "src/assets/image/simulator");
const base =
	"https://raw.githubusercontent.com/mikeli0623/star-rail-warp-sim/main/public/assets/";
const tree = JSON.parse(
	readFileSync(process.argv[2] ?? "/tmp/hsr-old-tree.json", "utf8")
);
const catalog: SimCatalog = JSON.parse(
	readFileSync("src/assets/data/simulator/catalog.json", "utf8")
);
const files = new Set<string>(
	tree.tree.map((entry: { path: string }) =>
		entry.path.replace("public/assets/", "")
	)
);
const jobs: { url: string; file: string }[] = [];
const fixed = [
	"warp-result.webp",
	"icon-warp.webp",
	"reveal-star.webp",
	"rings.webp",
	"star.webp",
	"new.webp",
	"glass-back.webp",
	"glass-front.webp",
	"warp-results/five-back.webp",
	"warp-results/seele.webp",
	"warp-results/march-7th.webp",
	"warp-results/amber.webp",
	...[...files].filter(path => /^(elem-|path-)[^/]+\.webp$/.test(path))
];
for (const file of fixed)
	jobs.push({
		url: base + file,
		file: join(root, "original", file.split("/").at(-1)!)
	});
for (const item of Object.values(catalog.items)) {
	if (files.has(`warp-results/${item.slug}.webp`))
		jobs.push({
			url: `${base}warp-results/${item.slug}.webp`,
			file: join(root, "results", `${item.id}.webp`)
		});
	if (item.kind === "character" && files.has(`splash/${item.slug}.webp`))
		jobs.push({
			url: `${base}splash/${item.slug}.webp`,
			file: join(root, "splash", `${item.id}.webp`)
		});
}
let downloaded = 0;
await mapLimited(
	jobs,
	async job => {
		if (existsSync(job.file)) return;
		const { data } = await axios.get<ArrayBuffer>(job.url, {
			responseType: "arraybuffer",
			timeout: 15000,
			maxContentLength: 15 * 1024 * 1024
		});
		const bytes = Buffer.from(data);
		await loadImage(bytes);
		mkdirSync(join(job.file, ".."), { recursive: true });
		writeFileSync(job.file, bytes);
		downloaded++;
	},
	6
);
writeFileSync(
	join(root, "SOURCES.json"),
	JSON.stringify(
		{
			source: "https://github.com/mikeli0623/star-rail-warp-sim",
			revision: tree.sha,
			assets: jobs.map(j => ({
				file: j.file.slice(root.length + 1),
				url: j.url
			}))
		},
		null,
		2
	) + "\n"
);
console.log(`Vendored ${downloaded} original assets (${jobs.length} total).`);

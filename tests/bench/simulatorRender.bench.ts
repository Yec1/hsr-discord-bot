/**
 * Render-time benchmark for `/warp simulator` result cards (not part of `npm test`).
 *   npx jest --config jest.config.cjs --testMatch "**\/bench/**\/simulatorRender.bench.ts" --runInBand
 * Optional: SIM_EVIDENCE=<dir> writes the rendered cards as lossless PNG.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { renderSimulatorCard } from "../../src/utilities/canvas/simulatorCard";
import { emptyPool } from "../../src/utilities/hsr/simulator/engine";
import type { SimCatalog, SimResult } from "../../src/utilities/hsr/simulator/types";

const RUNS = Number(process.env.RUNS ?? 8);
const EVIDENCE = process.env.SIM_EVIDENCE ?? "";
const LABEL = process.env.SIM_LABEL ?? "run";
const catalog: SimCatalog = JSON.parse(
	readFileSync("src/assets/data/simulator/catalog.json", "utf8")
);

function fixture(ids: string[]): SimResult {
	return {
		requestId: "bench",
		banner: catalog.banners[0]!,
		mode: "standard",
		state: emptyPool(),
		createdAt: 0,
		catalogUpdatedAt: catalog.updatedAt,
		pulls: ids.map((id, i) => ({
			item: catalog.items[id]!,
			new: i % 4 === 0,
			owned: 2,
			up: false,
			pity: i + 1,
			starlight: i % 4 === 0 ? 0 : 8,
			eidolon: i % 4 !== 0
		}))
	};
}

const CASES: Array<[string, string[]]> = [
	["ten", ["1102", "20000", "20001", "20002", "20003", "1001", "20004", "20005", "20006", "20007"]],
	["single-character", ["1102"]],
	["single-cone", ["23000"]]
];

const encodeMs: number[] = [];
const proto = Object.getPrototypeOf(createCanvas(1, 1));
const toBuffer = proto.toBuffer;
proto.toBuffer = function (this: any, ...args: any[]) {
	const start = performance.now();
	const value = toBuffer.apply(this, args);
	if (this.width === 1920) encodeMs.push(performance.now() - start);
	return value;
};

test.each(CASES)("simulator render %s", async (name, ids) => {
	const result = fixture(ids);
	encodeMs.length = 0;
	const times: number[] = [];
	let last: Buffer | null = null;
	for (let i = 0; i < RUNS; i++) {
		const start = performance.now();
		last = await renderSimulatorCard(result, "tw", true);
		times.push(performance.now() - start);
	}
	const sorted = [...times].sort((a, b) => a - b);
	console.log(
		`[${LABEL}] simulator ${name}: first ${times[0]!.toFixed(0)} ms, median ${sorted[Math.floor(sorted.length / 2)]!.toFixed(0)} ms, all ${times.map(t => t.toFixed(0)).join(",")} (${last!.length} bytes); webp encode ${encodeMs.map(t => t.toFixed(0)).join(",")}`
	);
	if (EVIDENCE) {
		mkdirSync(EVIDENCE, { recursive: true });
		const image = await loadImage(last!);
		const canvas = createCanvas(image.width, image.height);
		canvas.getContext("2d").drawImage(image, 0, 0);
		writeFileSync(join(EVIDENCE, `${LABEL}-${name}.png`), canvas.toBuffer("image/png"));
	}
}, 120_000);

import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Work around native memory kept by @napi-rs/canvas (measured on 1.0.0 on the Mac):
 * `loadImage(<file path>)` hands the path to the native side, which reads the file and keeps
 * those bytes after the Image is gone, for roughly the last 200 path loads of each isolate
 * (one 3.4 MB character portrait loaded 200 times by path: +755 MB RSS, then flat; from a
 * Buffer: +133 MB, flat from the first round). Reading the file here and passing a Buffer
 * decodes the same bytes with the same decoder, and the Buffer is freed with the Image.
 *
 * Must be evaluated before any module imports "@napi-rs/canvas": index.ts imports it first.
 * It patches the CommonJS exports through require (an ESM import here would freeze the
 * original into the package's ESM facade); ESM imports of the package made afterwards see the
 * wrapped function.
 */
type LoadImage = ((source: unknown, options?: unknown) => Promise<unknown>) & {
	readsFilesFirst?: true;
};

// Resolved from the project root, which the bot already runs in (assets are cwd-relative).
// If it cannot be resolved from there, leave the package alone rather than fail startup.
const canvas = (() => {
	try {
		return createRequire(path.join(process.cwd(), "package.json"))(
			"@napi-rs/canvas"
		) as { loadImage: LoadImage };
	} catch {
		return null;
	}
})();
const original = canvas?.loadImage;

const isLocalPath = (source: string) => !/^\s*(https?:|data:)/i.test(source);

let fileLoads = 0;
let fileBytes = 0;

if (canvas && original && !original.readsFilesFirst) {
	const wrapped: LoadImage = async (source, options) => {
		if (
			(typeof source === "string" && isLocalPath(source)) ||
			(source instanceof URL && source.protocol === "file:")
		) {
			// Not a readable file: let the original decide (it treats it as a URL or rejects), as before.
			const data = await readFile(source).catch(() => null);
			if (data) {
				fileLoads++;
				fileBytes += data.length;
				return original(data, options);
			}
		}
		return original(source, options);
	};
	wrapped.readsFilesFirst = true;
	canvas.loadImage = wrapped;
}

/** Whether loadImage in this isolate reads files first (shown in the memory log line). */
export const loadImageFixActive = (): boolean =>
	!!canvas?.loadImage.readsFilesFirst;

/** Local files decoded through loadImage in this isolate since start (for the memory log line). */
export const loadImageFileStats = () => ({
	loads: fileLoads,
	bytes: fileBytes
});

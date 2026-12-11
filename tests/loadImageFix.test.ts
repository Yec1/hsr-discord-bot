import { loadImageFileStats } from "../src/utilities/canvas/loadImageFix";
import { loadImage } from "@napi-rs/canvas";
import { readFileSync } from "node:fs";

const FILE = "./src/assets/image/element/fire.png";

describe("loadImage file workaround", () => {
	it("is what later imports of @napi-rs/canvas get", () => {
		expect((loadImage as any).readsFilesFirst).toBe(true);
		expect(
			(require("@napi-rs/canvas").loadImage as any).readsFilesFirst
		).toBe(true);
	});

	it("decodes a local file from a Buffer, with the same result as the bytes themselves", async () => {
		const before = loadImageFileStats();
		const fromPath: any = await loadImage(FILE);
		const fromBytes: any = await loadImage(readFileSync(FILE));
		expect(Buffer.isBuffer(fromPath.src)).toBe(true);
		expect([fromPath.width, fromPath.height]).toEqual([
			fromBytes.width,
			fromBytes.height
		]);
		expect(fromPath.width).toBeGreaterThan(0);
		const after = loadImageFileStats();
		expect(after.loads - before.loads).toBe(1);
		expect(after.bytes - before.bytes).toBe(readFileSync(FILE).length);
	});

	it("still rejects a path that is not a file", async () => {
		await expect(
			loadImage("./src/assets/image/does-not-exist.png")
		).rejects.toBeTruthy();
	});
});

import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	writeFileSync
} from "node:fs";
import { join } from "node:path";
import axios from "axios";
import { loadImage, type Image } from "@napi-rs/canvas";
import type { SimItem } from "./types.js";

const pending = new Map<string, Promise<Image | null>>();
const failed = new Map<string, number>();
const cacheDir = () => join(process.cwd(), "data/simulator-assets");
const allowed = new Set([
	"raw.githubusercontent.com",
	"act-webstatic.hoyoverse.com",
	"act-upload.hoyoverse.com",
	"upload-os-bbs.hoyolab.com"
]);
export function assetPath(url: string): string {
	return join(
		cacheDir(),
		createHash("sha256").update(url).digest("hex") + ".img"
	);
}
export function validAssetUrl(url: string): boolean {
	try {
		const u = new URL(url);
		return (
			u.protocol === "https:" &&
			allowed.has(u.hostname) &&
			!u.username &&
			!u.password &&
			!u.port
		);
	} catch {
		return false;
	}
}
export async function getSimAsset(
	url: string,
	offline = false
): Promise<Image | null> {
	if (!validAssetUrl(url)) return null;
	const path = assetPath(url);
	if (existsSync(path)) {
		try {
			return await loadImage(readFileSync(path));
		} catch {
			/* Replace corrupt cache. */
		}
	}
	if (offline || (failed.get(url) ?? 0) > Date.now()) return null;
	if (pending.has(url)) return pending.get(url)!;
	const promise = (async () => {
		try {
			const response = await axios.get<ArrayBuffer>(url, {
				responseType: "arraybuffer",
				timeout: 10000,
				maxContentLength: 12 * 1024 * 1024,
				maxRedirects: 0
			});
			const bytes = Buffer.from(response.data);
			const image = await loadImage(bytes);
			if (image.width > 10000 || image.height > 10000)
				throw new Error("Oversized image");
			mkdirSync(cacheDir(), { recursive: true });
			const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
			writeFileSync(temp, bytes);
			renameSync(temp, path);
			return image;
		} catch {
			failed.set(url, Date.now() + 60_000);
			if (failed.size > 500) failed.delete(failed.keys().next().value!);
			return null;
		} finally {
			pending.delete(url);
		}
	})();
	pending.set(url, promise);
	return promise;
}
export async function itemImage(
	item: SimItem,
	offline = false,
	portraitOnly = false
): Promise<Image | null> {
	const local = join(
		process.cwd(),
		"src/assets/image",
		item.kind === "character"
			? "character_portrait"
			: "light_cone_portrait",
		`${item.id}.png`
	);
	if (existsSync(local)) {
		try {
			return await loadImage(local);
		} catch {
			/* Try cached remote. */
		}
	}
	const portrait = await getSimAsset(item.portrait, offline);
	return (
		portrait ??
		(portraitOnly ? null : await getSimAsset(item.icon, offline))
	);
}

/** Download full artwork, never treating the small inventory book icon as a portrait. */
export async function prepareItemArtwork(item: SimItem): Promise<boolean> {
	if (item.preview) await getSimAsset(item.preview);
	if (await itemImage(item, false, true)) return true;
	if (!item.wikiId || !/^\d+$/.test(item.wikiId)) return false;
	try {
		const { data } = await axios.get(
			`https://sg-wiki-api-static.hoyolab.com/hoyowiki/hsr/wapi/entry_page`,
			{
				params: { entry_page_id: item.wikiId },
				headers: { "x-rpc-wiki_app": "hsr", "x-rpc-language": "zh-tw" },
				timeout: 10000,
				maxContentLength: 5 * 1024 * 1024,
				maxRedirects: 0
			}
		);
		const page = data?.data?.page;
		if (data?.retcode !== 0 || page?.name !== item.names.tw) return false;
		const urls: string[] = [];
		for (const module of page.modules ?? [])
			for (const component of module.components ?? []) {
				if (
					component.component_id !== "gallery_character" ||
					!component.data
				)
					continue;
				const gallery = JSON.parse(component.data);
				if (typeof gallery.pic === "string") urls.push(gallery.pic);
			}
		if (typeof page.header_img_url === "string")
			urls.push(page.header_img_url);
		for (const url of urls) {
			const image = await getSimAsset(url);
			if (!image || image.width < 256 || image.height < 400) continue;
			if (
				item.kind === "lightcone" &&
				(image.height / image.width < 1.2 ||
					image.height / image.width > 2)
			)
				continue;
			item.portrait = url;
			return true;
		}
	} catch {
		/* Keep this item pending; the scheduled refresh retries it. */
	}
	return false;
}
export async function mapLimited<T, R>(
	values: T[],
	fn: (value: T) => Promise<R>,
	concurrency = 3
): Promise<R[]> {
	let index = 0;
	const output: R[] = [];
	await Promise.all(
		Array.from(
			{ length: Math.min(concurrency, values.length) },
			async () => {
				while (index < values.length) {
					const current = index++;
					output[current] = await fn(values[current]!);
				}
			}
		)
	);
	return output;
}

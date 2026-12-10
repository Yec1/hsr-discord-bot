import { EmbedBuilder } from "discord.js";
import { join } from "path";
import axios from "axios";
import { database } from "@/index.js";
import { getRandomColor } from "../index.js";
import {
	createCanvas,
	loadImage,
	GlobalFonts,
	Canvas,
	Image
} from "@napi-rs/canvas";

// 类型定义
interface WarpItem {
	id: string;
	name: string;
	type: string;
	time: string;
	rank: string;
	count?: number;
}

interface WarpData {
	type: string;
	size: number;
	data: WarpItem[];
}

interface WarpList {
	total: number;
	average: number;
	pity: number;
	data: WarpItem[];
}

interface WarpHistory {
	character: WarpList;
	light_cone: WarpList;
	regular: WarpList;
	collaboration_character: WarpList;
	collaboration_light_cone: WarpList;
}

GlobalFonts.registerFromPath(
	join(".", "src", ".", "assets", "URW-DIN-Arabic-Medium.ttf"),
	"URW DIN Arabic"
);
GlobalFonts.registerFromPath(
	join(".", "src", ".", "assets", "RPG_CN.ttf"),
	"Hanyi"
);

const image_Header =
	"https://raw.githubusercontent.com/Mar-7th/StarRailRes/master/";

const sleep = (time: number): Promise<void> =>
	new Promise(res => setTimeout(res, time));

// 移除全域圖片快取以節省記憶體
const warpImageLoadPromises = new Map<string, Promise<Canvas | Image>>();

// 簡化的圖片載入函數，不進行全域快取
async function loadImageAsync(url: string): Promise<Canvas | Image> {
	// 防止重複加載正在進行中的請求
	if (warpImageLoadPromises.has(url)) {
		return await warpImageLoadPromises.get(url)!;
	}

	// 創建加載 Promise
	const loadPromise = (async () => {
		try {
			return await loadImage(url);
		} catch {
			// 創建一個簡單的空白圖片作為最後的備用方案
			const canvas = createCanvas(64, 64);
			const ctx = canvas.getContext("2d");
			ctx.fillStyle = "#333333";
			ctx.fillRect(0, 0, 64, 64);
			ctx.fillStyle = "#FFFFFF";
			ctx.font = "12px 'URW DIN Arabic'";
			ctx.textAlign = "center";
			ctx.fillText("加載失敗", 32, 32);
			return canvas;
		}
	})();

	warpImageLoadPromises.set(url, loadPromise);

	// 30秒後清理 Promise 標記
	setTimeout(() => {
		warpImageLoadPromises.delete(url);
	}, 30000);

	return await loadPromise;
}

// 移除清理函數，因為不再有全域快取
function clearWarpImageCache(): void {
	warpImageLoadPromises.clear();
}

async function fetchWarpData(
	query: URLSearchParams,
	id: number,
	endId: number
): Promise<any> {
	query.set("gacha_type", id.toString());
	query.set("end_id", endId.toString());

	let gachaURLPath = "getGachaLog";
	if (id === 21 || id === 22) {
		gachaURLPath = "getLdGachaLog";
	}

	const url = `https://public-operation-hkrpg-sg.hoyoverse.com/common/gacha_record/api/${gachaURLPath}?${query}`;

	return axios
		.get(url, {
			headers: {
				"User-Agent":
					"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
			}
		})
		.then(response => response.data);
}

async function warpLog(
	input: string,
	interaction: any,
	tr: any
): Promise<WarpHistory | undefined> {
	const type: Record<string, string> = {
		character: tr("warp_TypeCharacter"),
		light_cone: tr("warp_TypeLightcone"),
		regular: tr("warp_TypeRegular"),
		collaboration_character: tr("warp_TypeCollaborationCharacter"),
		collaboration_light_cone: tr("warp_TypeCollaborationLightcone")
	};

	const takumiQuery = new URLSearchParams({
		authkey_ver: "1",
		sign_type: "2",
		game_biz: "hkrpg_global",
		lang: "en",
		authkey: "",
		region: "",
		gacha_type: "0",
		size: "20",
		end_id: "0"
	});

	const queryParams = new URLSearchParams(input);
	const authkey = queryParams.get("authkey");
	let region = queryParams.get("region");
	const lastId = queryParams.get("end_id");
	const gachaTypes: Record<string, number> = {
		collaboration_character: 21,
		collaboration_light_cone: 22,
		character: 11,
		light_cone: 12,
		regular: 1
	};

	if (authkey) {
		const query = takumiQuery;
		query.set("authkey", authkey);

		const warps: WarpData[] = [];

		if (region) query.set("region", region);
		for (const [gachaType, id] of Object.entries(gachaTypes)) {
			interaction.editReply({
				embeds: [
					new EmbedBuilder()
						.setColor(getRandomColor() as any)
						.setTitle(
							tr("warp_Loading", {
								a: type[gachaType]
							})
						)
						.setThumbnail(
							"https://media.discordapp.net/attachments/1057244827688910850/1119941063780601856/hertaa1.gif"
						)
				]
			});

			let last_id = 0;
			const tempWarps: WarpItem[] = [];

			while (true) {
				const warpData = await fetchWarpData(query, id, last_id);
				// The first page doubles as the old separate region probe.
				if (!region && warpData?.region) {
					region = warpData.region;
					query.set("region", region!);
				}

				if (warpData && warpData.data) {
					const listLength = warpData.data.list.length - 1;
					if (listLength < 0) break;

					for (const warp of warpData.data.list) {
						if (warp.id == lastId) break;
						tempWarps.push({
							id: warp.item_id,
							name: warp.name.toLowerCase().replaceAll(" ", "_"),
							type: warp.item_type
								.toLowerCase()
								.replaceAll(" ", "_"),
							time: warp.time,
							rank: warp.rank_type
						});
					}

					last_id = warpData.data.list[listLength].id;
					await sleep(500);
				} else break;
			}

			warps.push({
				type: gachaType,
				size: tempWarps.length,
				data: tempWarps
			});

			await sleep(1000);
		}

		const list: WarpHistory = {
			character: { total: 0, average: 0, pity: 0, data: [] },
			light_cone: { total: 0, average: 0, pity: 0, data: [] },
			regular: { total: 0, average: 0, pity: 0, data: [] },
			collaboration_character: {
				total: 0,
				average: 0,
				pity: 0,
				data: []
			},
			collaboration_light_cone: {
				total: 0,
				average: 0,
				pity: 0,
				data: []
			}
		};

		for (const warp of warps) {
			const { type: warpType, data: warpData } = warp;
			let total = 0;
			let count = 0;

			for (const index of warpData.reverse()) {
				total++;
				if (index.rank === "5") {
					list[warpType as keyof WarpHistory].data.push({
						id: index.id,
						type: index.type,
						name: index.name,
						time: index.time,
						rank: index.rank,
						count: count + 1
					});
					count = 0;
				} else {
					count++;
				}
			}

			const { data } = list[warpType as keyof WarpHistory];
			data.reverse();
			list[warpType as keyof WarpHistory].pity = count;
			list[warpType as keyof WarpHistory].average = data.length
				? parseFloat(
						(
							data.reduce((acc, i) => acc + (i.count || 0), 0) /
							data.length
						).toFixed(2)
					)
				: 0;
			list[warpType as keyof WarpHistory].total = total;
		}

		try {
			await saveWarpHistory(interaction.user.id, list);
		} catch (error) {
			console.error("保存抽卡历史记录失败:", error);
		}

		return list;
	}

	// 如果没有 authkey，返回 undefined
	return undefined;
}

async function warpLogImage(
	tr: any,
	datas: any,
	title: string,
	userId?: string
): Promise<Buffer> {
	try {
		// 如果有用户ID，尝试获取合并后的历史记录
		let mergedData = datas;

		if (userId) {
			try {
				const savedHistory = await getWarpHistory(userId);
				if (savedHistory && savedHistory[title.toLowerCase()]) {
					const savedTypeData = savedHistory[title.toLowerCase()];
					const currentTypeData = datas;

					// 合并数据，使用时间戳去重
					const mergedItems = new Map();

					// 先添加已保存的数据
					if (savedTypeData.data && savedTypeData.data.length > 0) {
						savedTypeData.data.forEach((item: any) => {
							const key = `${item.id}_${item.time}`;
							mergedItems.set(key, item);
						});
					}

					// 再添加当前的新数据（会覆盖重复的）
					if (
						currentTypeData.data &&
						currentTypeData.data.length > 0
					) {
						currentTypeData.data.forEach((item: any) => {
							const key = `${item.id}_${item.time}`;
							mergedItems.set(key, item);
						});
					}

					// 转换为数组并按时间排序
					const mergedDataArray = Array.from(
						mergedItems.values()
					).sort((a: any, b: any) => {
						const timeA = new Date(a.time).getTime();
						const timeB = new Date(b.time).getTime();
						return timeB - timeA;
					});

					// 重新计算统计信息
					let total = mergedDataArray.length;
					let count = 0;
					const counts: number[] = [];

					// 从最新的数据开始计算保底
					for (let i = mergedDataArray.length - 1; i >= 0; i--) {
						const item = mergedDataArray[i];
						count++;
						if (item.rank === "5") {
							counts.push(count);
							count = 0;
						}
					}

					const pity = count;
					const average =
						counts.length > 0
							? parseFloat(
									(
										counts.reduce(
											(acc, val) => acc + val,
											0
										) / counts.length
									).toFixed(2)
								)
							: 0;

					// 创建合并后的数据结构
					mergedData = {
						...currentTypeData,
						data: mergedDataArray,
						total: total,
						pity: pity,
						average: average
					};

					console.log(
						`[WarpLogImage] 用户 ${userId} 的 ${title} 记录已合并，总计 ${total} 条记录`
					);
				}
			} catch (error) {
				console.error(
					`[WarpLogImage] 获取用户 ${userId} 的历史记录失败:`,
					error
				);
				// 如果获取失败，继续使用原始数据
			}
		}

		// 检查数据是否有效
		if (!mergedData || !mergedData.data) {
			throw new Error(tr("draw_InvalidData"));
		}

		// 限制处理的数据量，避免过多的渲染操作
		const maxItems = 23;
		const historyData = [...mergedData.data.slice(0, maxItems)];
		historyData.unshift({ count: mergedData.pity });

		// ... existing code for canvas creation and rendering ...
		// 创建画布 - 使用更小的尺寸以提高性能
		const canvas = createCanvas(1370, 900);
		const ctx = canvas.getContext("2d");

		// 使用离屏渲染缓存常用元素
		const circleCache = new Map();
		const rectCache = new Map();

		// 预加载所有图像资源，避免渲染过程中的等待
		const imagePromises = [
			// 背景和UI元素
			loadImageAsync("./src/assets/image/warp/bg.jpg").catch(() => null),
			loadImageAsync(image_Header + "icon/sign/DrawcardIcon.png"),
			loadImageAsync(image_Header + "icon/deco/StarBig.png"),
			loadImageAsync(image_Header + "icon/item/102.png"),
			loadImageAsync(image_Header + "icon/item/900001.png"),
			// 预加载角色/光锥图像
			...historyData.map((res: any, index: number) => {
				if (index === 0)
					return loadImageAsync(
						image_Header + "icon/character/None.png"
					);
				if (!res.id || !res.type) return Promise.resolve(null);
				const imagePath = `icon/${res.type == "light_cone" ? "light_cone" : "avatar"}/${res.id}.png`;
				return loadImageAsync(image_Header + imagePath);
			})
		];

		// 并行加载所有图像
		const [bg, drawIcon, star, item102, item900001, ...characterImages] =
			await Promise.all(imagePromises);

		// 绘制背景
		if (bg) {
			ctx.drawImage(bg, 0, 0, 1920, 1080);
		} else {
			// 创建一个简单的背景
			ctx.fillStyle = "#1A1A2E";
			ctx.fillRect(0, 0, 1370, 900);
		}

		// 绘制标题区域
		if (drawIcon) {
			ctx.drawImage(drawIcon, 50, 22.5, 64, 64);
		}
		ctx.font = "48px 'Hanyi', URW DIN Arabic, Arial, sans-serif'";
		ctx.fillStyle = "#F1C376";
		ctx.textAlign = "left";
		ctx.fillText(`${title} ${tr("warplog_Title")}`, 130, 70);

		// 绘制统计信息 - 使用批处理减少状态切换
		const statItems = [
			{
				label: tr("warplog_Count"),
				value: `${mergedData.total}`,
				y: 250,
				icon: item102
			},
			{
				label: tr("warplog_Cost"),
				value: `${mergedData.total * 160}`,
				y: 300,
				icon: item900001
			},
			{
				label: tr("warplog_5Count"),
				value: `${mergedData?.data.length}`,
				y: 350
			},
			{
				label: tr("warplog_5CountAverage"),
				value: `${mergedData.average}`,
				y: 400
			}
		];

		// 批量绘制标签
		ctx.font = "bold 24px 'Hanyi', URW DIN Arabic, Arial, sans-serif'";
		ctx.fillStyle = "#FFFFFF";
		ctx.textAlign = "left";
		for (const item of statItems) {
			ctx.fillText(item.label, 55, item.y);
		}

		// 批量绘制值
		ctx.font = "bold 24px 'URW DIN Arabic', Arial, sans-serif'";
		ctx.fillStyle = "#80B3FF";
		ctx.textAlign = "right";
		for (const item of statItems) {
			ctx.fillText(item.value, 400, item.y + 2.5);
		}

		// 绘制图标
		for (const item of statItems) {
			if (item.icon) {
				ctx.drawImage(item.icon, 410, item.y - 25, 36, 36);
			}
		}

		// 绘制历史记录标题
		if (star) {
			ctx.drawImage(star, 530, 103, 60, 60);
		}
		ctx.font = "38px 'Hanyi', URW DIN Arabic, Arial, sans-serif'";
		ctx.fillStyle = "#FFFFFF";
		ctx.textAlign = "left";
		ctx.fillText(`${tr("warplog_React")}`, 600, 145);

		// 创建进度条颜色映射函数
		const getProgressColor = (progress: number): string => {
			if (progress <= 50) return "#9DF1DF";
			if (progress <= 70) return "#FFBB5C";
			return "#FF6969";
		};

		// 预先计算布局
		const layout = [];
		for (let i = 0; i < historyData.length; i++) {
			const y = Math.floor(i / 5);
			const x = i % 5;
			const centerX = 600 + x * 150;
			const centerY = 250 + y * 130;

			layout.push({
				centerX,
				centerY,
				rectX: 610 + x * 150,
				rectY: 270 + y * 130
			});
		}

		// 创建圆形进度条缓存函数
		const getCircleCanvas = (
			progress: number,
			radius: number,
			lineWidth: number
		): Canvas => {
			const cacheKey = `${progress}-${radius}-${lineWidth}`;
			if (circleCache.has(cacheKey)) return circleCache.get(cacheKey);

			const size = (radius + lineWidth) * 2;
			const circleCanvas = createCanvas(size, size);
			const circleCtx = circleCanvas.getContext("2d");

			const centerX = size / 2;
			const centerY = size / 2;
			const startAngle = -Math.PI / 2;
			const endAngle = startAngle + (progress / 100) * (2 * Math.PI);

			// 绘制背景
			circleCtx.beginPath();
			circleCtx.arc(centerX, centerY, radius, 0, 2 * Math.PI);
			circleCtx.lineWidth = lineWidth;
			circleCtx.strokeStyle = "#000000";
			circleCtx.stroke();

			// 绘制进度
			circleCtx.beginPath();
			circleCtx.arc(centerX, centerY, radius, startAngle, endAngle);
			circleCtx.lineWidth = lineWidth;
			circleCtx.strokeStyle = getProgressColor(progress);
			circleCtx.lineCap = "round";
			circleCtx.stroke();

			circleCache.set(cacheKey, circleCanvas);
			return circleCanvas;
		};

		// 创建矩形计数框缓存函数
		const getRectCanvas = (): Canvas => {
			if (rectCache.has("default")) return rectCache.get("default");

			const rectWidth = 60;
			const rectHeight = 30;
			const cornerRadius = 17.5;

			const rectCanvas = createCanvas(rectWidth, rectHeight);
			const rectCtx = rectCanvas.getContext("2d");

			rectCtx.fillStyle = "#FFFFFF";
			rectCtx.beginPath();
			rectCtx.moveTo(cornerRadius, 0);
			rectCtx.lineTo(rectWidth - cornerRadius, 0);
			rectCtx.quadraticCurveTo(rectWidth, 0, rectWidth, cornerRadius);
			rectCtx.lineTo(rectWidth, rectHeight - cornerRadius);
			rectCtx.quadraticCurveTo(
				rectWidth,
				rectHeight,
				rectWidth - cornerRadius,
				rectHeight
			);
			rectCtx.lineTo(cornerRadius, rectHeight);
			rectCtx.quadraticCurveTo(
				0,
				rectHeight,
				0,
				rectHeight - cornerRadius
			);
			rectCtx.lineTo(0, cornerRadius);
			rectCtx.quadraticCurveTo(0, 0, cornerRadius, 0);
			rectCtx.fill();

			rectCache.set("default", rectCanvas);
			return rectCanvas;
		};

		// 批量绘制历史记录
		const radius = 55;
		const lineWidth = 8;
		const rectCanvas = getRectCanvas();

		// 使用requestAnimationFrame模拟的批处理渲染
		for (let i = 0; i < historyData.length; i++) {
			try {
				const res = historyData[i];
				if (!res) continue;

				const progress = res.count || 0;
				const layoutItem = layout[i];
				if (!layoutItem) continue;

				const { centerX, centerY, rectX, rectY } = layoutItem;

				// 绘制进度圆
				const circleCanvas = getCircleCanvas(
					progress,
					radius,
					lineWidth
				);
				ctx.drawImage(
					circleCanvas,
					centerX - circleCanvas.width / 2,
					centerY - circleCanvas.height / 2
				);

				// 绘制角色/光锥图像
				const image = characterImages[i];
				if (image) {
					const imageWidth = 2 * (radius - lineWidth);
					const imageHeight = 2 * (radius - lineWidth);
					const imageX = centerX - imageWidth / 2;
					const imageY = centerY - imageHeight / 2;
					ctx.drawImage(
						image,
						imageX,
						imageY,
						imageWidth,
						imageHeight
					);
				}

				// 绘制计数框
				ctx.drawImage(rectCanvas, rectX, rectY);

				// 绘制计数文本
				ctx.font = "bold 20px 'URW DIN Arabic', Arial, sans-serif'";
				ctx.fillStyle = "#000000";
				ctx.textAlign = "center";
				ctx.fillText(`${progress}`, rectX + 30, rectY + 22.5);
			} catch {
				// 静默处理错误，继续下一个项目
				continue;
			}
		}

		// 清理缓存
		circleCache.clear();
		rectCache.clear();

		// 返回结果
		const result = canvas.toBuffer("image/webp");
		if (!result) {
			throw new Error(tr("draw_CanvasError"));
		}
		return result;
	} catch (e) {
		throw new Error(tr("draw_Error") + ": " + (e as Error).message);
	}
}

/**
 * 保存用戶抽卡紀錄到資料庫
 * @param {string} userId - 用戶ID
 * @param {Object} warpData - 抽卡資料
 */
async function saveWarpHistory(
	userId: string,
	warpData: WarpHistory
): Promise<WarpHistory> {
	try {
		// 獲取現有記錄
		const existingData = (await database.get(`${userId}.warpHistory`)) || {
			character: { total: 0, data: [], lastUpdated: 0 },
			light_cone: { total: 0, data: [], lastUpdated: 0 },
			regular: { total: 0, data: [], lastUpdated: 0 },
			lastUpdated: 0
		};

		// 合併新資料，使用時間戳進行去重
		for (const type of ["character", "light_cone", "regular"]) {
			if (
				warpData[type as keyof WarpHistory] &&
				warpData[type as keyof WarpHistory].data
			) {
				const newItems = warpData[type as keyof WarpHistory].data;
				const existingItems = existingData[type].data || [];

				// 創建現有資料的查找映射，使用 item_id + time 作為唯一鍵
				const existingMap = new Map();
				existingItems.forEach((item: WarpItem) => {
					const key = `${item.id}_${item.time}`;
					existingMap.set(key, item);
				});

				// 過濾出真正的新資料
				const trulyNewItems = newItems.filter((newItem: WarpItem) => {
					const key = `${newItem.id}_${newItem.time}`;
					return !existingMap.has(key);
				});

				// 合併資料，新資料放在前面（時間更近）
				existingData[type].data = [...trulyNewItems, ...existingItems];

				// 按時間排序，最新的在前面
				existingData[type].data.sort((a: WarpItem, b: WarpItem) => {
					const timeA = new Date(a.time).getTime();
					const timeB = new Date(b.time).getTime();
					return timeB - timeA;
				});

				// 更新總數和統計信息
				existingData[type].total = existingData[type].data.length;

				// 重新計算平均值和保底計數
				if (existingData[type].data.length > 0) {
					let count = 0;
					const counts: number[] = [];

					// 從最新的資料開始計算保底
					for (
						let i = existingData[type].data.length - 1;
						i >= 0;
						i--
					) {
						const item = existingData[type].data[i];
						count++;
						if (item.rank === "5") {
							counts.push(count);
							count = 0;
						}
					}

					// 當前保底計數
					existingData[type].pity = count;

					// 計算平均保底
					existingData[type].average =
						counts.length > 0
							? parseFloat(
									(
										counts.reduce(
											(acc, val) => acc + val,
											0
										) / counts.length
									).toFixed(2)
								)
							: 0;
				}

				// 記錄該類型資料的最後更新時間
				existingData[type].lastUpdated = Date.now();
			}
		}

		// 更新整體最後更新時間
		existingData.lastUpdated = Date.now();

		// 保存到資料庫
		await database.set(`${userId}.warpHistory`, existingData);

		console.log(
			`[Warp History] 用戶 ${userId} 的抽卡紀錄已更新，新增 ${warpData.character?.data?.length || 0} 條角色記錄，${warpData.light_cone?.data?.length || 0} 條光錐記錄`
		);

		return existingData;
	} catch (error) {
		console.error("保存抽卡紀錄失敗:", error);
		throw error;
	}
}

/**
 * 獲取用戶抽卡紀錄
 * @param {string} userId - 用戶ID
 * @param {string} type - 記錄類型 (character, light_cone, regular)
 * @returns {Object} 抽卡紀錄
 */
async function getWarpHistory(
	userId: string,
	type: string | null = null
): Promise<any> {
	try {
		const history = await database.get(`${userId}.warpHistory`);
		if (!history) return null;

		if (type && history[type]) {
			return history[type];
		}

		return history;
	} catch (error) {
		console.error("獲取抽卡紀錄失敗:", error);
		return null;
	}
}

/**
 * 導入用戶抽卡紀錄
 * @param {string} userId - 用戶ID
 * @param {Object} importedData - 要導入的抽卡紀錄資料
 * @returns {Object} 導入的抽卡紀錄
 */
async function importWarpHistory(
	userId: string,
	importedData: any
): Promise<any> {
	try {
		// 驗證資料格式
		if (
			!importedData.character ||
			!importedData.light_cone ||
			!importedData.regular
		) {
			throw new Error("無效的抽卡紀錄格式");
		}

		// 保存到資料庫
		await database.set(`${userId}.warpHistory`, importedData);

		return importedData;
	} catch (error) {
		console.error("導入抽卡紀錄失敗:", error);
		throw error;
	}
}

export {
	warpLog,
	warpLogImage,
	saveWarpHistory,
	getWarpHistory,
	importWarpHistory,
	clearWarpImageCache
};

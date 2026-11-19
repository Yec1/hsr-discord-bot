import type { PoolKind, SimLocale } from "./types.js";
export const COPY = {
	tw: {
		title: "躍遷結果",
		standard: "標準模擬",
		custom: "自訂模擬",
		subtitle: "群星之間，每一次相遇皆有迴響",
		pity: "目前已墊",
		guarantee: "下次五星必為 UP",
		rate: "軟保底採模擬估計",
		collection: "持有",
		starlight: "星芒",
		eidolon: "星魂",
		new: "首次獲得",
		updated: "資料更新",
		skip: "跳過動畫",
		again: "再抽十次",
		single: "再抽一次",
		error: "暫時無法完成模擬，請稍後再試。",
		saved: "設定已儲存。只套用於自訂模式。",
		reset: "新版模擬已啟用：保底、收藏與自訂設定重新開始，舊資料已封存。",
		noPool: "找不到可用的卡池，請重新選擇卡池。",
		choose: "請選擇本次 UP 目標",
		notOwner: "這個操作只屬於原本的使用者。",
		invalid: "設定無效：請檢查機率範圍、整數保底及目前墊抽。",
		expired: "這份結果已無法恢復，請重新使用模擬指令。",
		fallback: "圖片暫時無法產生，以下是已保存的抽卡結果。",
		replay: "重新顯示結果",
		nonUp: "選擇 7 位非 UP 五星角色",
		nonUpSaved: "非 UP 名單已儲存；不適用於較舊版本時會使用該版預設名單。",
		needTarget: "此卡池需要選擇 UP 目標。",
		beginnerLimit: "始發躍遷僅限十抽，總計最多 50 抽。",
		reward: "300 抽自選獎勵",
		unavailableReward: "累計常駐 300 抽後可領取一次自選獎勵。",
		rateLabels: [
			"目前五星墊抽",
			"軟保底起始抽數",
			"五星硬保底",
			"五星基礎機率（0～1）",
			"五星 UP 機率（0～1）"
		],
		pools: {
			character: "限定角色",
			lightcone: "限定光錐",
			standard: "群星躍遷",
			beginner: "始發躍遷",
			"collab-character": "合作角色",
			"collab-lightcone": "合作光錐"
		}
	},
	cn: {
		title: "跃迁结果",
		standard: "标准模拟",
		custom: "自定义模拟",
		subtitle: "群星之间，每一次相遇皆有回响",
		pity: "当前已垫",
		guarantee: "下次五星必为 UP",
		rate: "软保底采用模拟估计",
		collection: "持有",
		starlight: "星芒",
		eidolon: "星魂",
		new: "首次获得",
		updated: "数据更新",
		skip: "跳过动画",
		again: "再抽十次",
		single: "再抽一次",
		error: "暂时无法完成模拟，请稍后再试。",
		saved: "设置已保存。仅用于自定义模式。",
		reset: "新版模拟已启用：保底、收藏与自定义设置重新开始，旧数据已封存。",
		noPool: "找不到可用卡池，请重新选择卡池。",
		choose: "请选择本次 UP 目标",
		notOwner: "此操作仅属于原用户。",
		invalid: "设置无效：请检查概率范围、整数保底和当前垫抽。",
		expired: "此结果无法恢复，请重新使用模拟指令。",
		fallback: "图片暂时无法生成，以下是已保存的抽卡结果。",
		replay: "重新显示结果",
		nonUp: "选择 7 位非 UP 五星角色",
		nonUpSaved: "非 UP 名单已保存；不适用于旧版本时使用该版本默认名单。",
		needTarget: "此卡池需要选择 UP 目标。",
		beginnerLimit: "始发跃迁仅限十抽，最多 50 抽。",
		reward: "300 抽自选奖励",
		unavailableReward: "累计常驻 300 抽后可领取一次自选奖励。",
		rateLabels: [
			"当前五星垫抽",
			"软保底起始抽数",
			"五星硬保底",
			"五星基础概率（0～1）",
			"五星 UP 概率（0～1）"
		],
		pools: {
			character: "限定角色",
			lightcone: "限定光锥",
			standard: "群星跃迁",
			beginner: "始发跃迁",
			"collab-character": "合作角色",
			"collab-lightcone": "合作光锥"
		}
	},
	en: {
		title: "Warp Results",
		standard: "Standard simulation",
		custom: "Custom simulation",
		subtitle: "Every encounter leaves an echo among the stars",
		pity: "Current pity",
		guarantee: "Next 5★ guaranteed UP",
		rate: "Estimated soft pity",
		collection: "Owned",
		starlight: "Starlight",
		eidolon: "Eidolon",
		new: "First obtained",
		updated: "Data updated",
		skip: "Skip animation",
		again: "Warp ×10",
		single: "Warp ×1",
		error: "Simulation unavailable. Please try again later.",
		saved: "Settings saved for custom mode only.",
		reset: "New simulator: pity, collection and custom settings start fresh. Old data is archived.",
		noPool: "No matching banner. Please select a banner again.",
		choose: "Choose the UP target",
		notOwner: "Only the original user can use this control.",
		invalid:
			"Invalid settings. Check rates, integer pity limits and current pity.",
		expired: "This result is unavailable. Start a new simulation.",
		fallback: "Image unavailable. These are your saved results.",
		replay: "Show result again",
		nonUp: "Select 7 non-UP five-star characters",
		nonUpSaved:
			"Non-UP selection saved. Older versions use their defaults if this selection is ineligible.",
		needTarget: "This banner requires an UP target.",
		beginnerLimit: "Departure Warp allows ten-pulls only, up to 50 pulls.",
		reward: "300-warp selection reward",
		unavailableReward:
			"Claim one selection reward after 300 standard warps.",
		rateLabels: [
			"Current five-star pity",
			"Soft pity starts on pull",
			"Five-star hard pity",
			"Base five-star chance (0–1)",
			"Five-star UP chance (0–1)"
		],
		pools: {
			character: "Character event",
			lightcone: "Light cone event",
			standard: "Stellar Warp",
			beginner: "Departure Warp",
			"collab-character": "Collaboration character",
			"collab-lightcone": "Collaboration light cone"
		}
	}
} as const;
export const poolKinds = Object.keys(COPY.en.pools) as PoolKind[];
export function simLocale(value?: string): SimLocale {
	return value === "en" || value?.startsWith("en-")
		? "en"
		: value === "cn" || value === "zh-CN"
			? "cn"
			: "tw";
}

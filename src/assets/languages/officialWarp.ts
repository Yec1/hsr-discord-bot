export const OFFICIAL_WARP_POOL_LABELS = {
	tw: {
		character: "角色活動躍遷", lightCone: "光錐活動躍遷",
		collabCharacter: "合作角色躍遷", collabLightCone: "合作光錐躍遷",
		standard: "群星躍遷", newbie: "始發躍遷"
	},
	cn: {
		character: "角色活动跃迁", lightCone: "光锥活动跃迁",
		collabCharacter: "合作角色跃迁", collabLightCone: "合作光锥跃迁",
		standard: "群星跃迁", newbie: "始发跃迁"
	},
	en: {
		character: "Character Event Warp", lightCone: "Light Cone Event Warp",
		collabCharacter: "Collaboration Character Warp", collabLightCone: "Collaboration Light Cone Warp",
		standard: "Stellar Warp", newbie: "Departure Warp"
	}
} as const;

export const OFFICIAL_WARP_COMMAND_COPY = {
	tw: {
		selectType: "選擇卡池類別", overview: "總覽", previous: "上一頁", next: "下一頁",
		previousBanners: "上一批卡池", nextBanners: "下一批卡池", selectBanner: "選擇版本卡池",
		notOwner: "這個選單不屬於你。", fetchFailed: "HoYoLAB 無法取得官方躍遷紀錄，請重新登入帳號後再試。",
		renderFailed: "這一頁暫時無法繪製。", expired: "這份躍遷紀錄選單已過期，請重新執行 `/warp log`。"
	},
	cn: {
		selectType: "选择卡池类别", overview: "总览", previous: "上一页", next: "下一页",
		previousBanners: "上一批卡池", nextBanners: "下一批卡池", selectBanner: "选择版本卡池",
		notOwner: "这个菜单不属于你。", fetchFailed: "HoYoLAB 无法获取官方跃迁记录，请重新登录账号后重试。",
		renderFailed: "这一页暂时无法绘制。", expired: "这份跃迁记录菜单已过期，请重新执行 `/warp log`。"
	},
	en: {
		selectType: "Select a warp type", overview: "Overview", previous: "Previous", next: "Next",
		previousBanners: "Previous banners", nextBanners: "Next banners", selectBanner: "Select a banner",
		notOwner: "This menu is not yours.", fetchFailed: "HoYoLAB could not fetch the official warp records. Please sign in again and retry.",
		renderFailed: "Unable to render this page.", expired: "This warp record menu has expired. Run `/warp log` again."
	}
} as const;

export const OFFICIAL_WARP_CANVAS_COPY = {
	tw: {
		title: "躍遷紀錄統計", delay: "官方資料預計存在 1～2 小時延遲", recentPools: "躍遷次數統計 · 最近卡池",
		recentFive: "最近五星", warped: "已躍遷", older: "更早紀錄", pity: "目前已墊", pull: "抽",
		obtained: "獲得", saved: "永久保存自", empty: "尚未保存五星紀錄", continued: "續",
		history: "已保存五星", lastSync: "最後同步", totalPulls: "總抽數", upRate: "UP 不歪率",
		averageUp: "平均 UP 抽數", averageFive: "平均五星抽數", total: "累積", bannerRecords: "卡池紀錄"
	},
	cn: {
		title: "跃迁纪录统计", delay: "官方数据预计存在 1～2 小时延迟", recentPools: "跃迁次数统计 · 最近卡池",
		recentFive: "最近五星", warped: "已跃迁", older: "更早纪录", pity: "目前已垫", pull: "抽",
		obtained: "获得", saved: "永久保存自", empty: "尚未保存五星纪录", continued: "续",
		history: "已保存五星", lastSync: "最后同步", totalPulls: "总抽数", upRate: "UP 不歪率",
		averageUp: "平均 UP 抽数", averageFive: "平均五星抽数", total: "累计", bannerRecords: "卡池记录"
	},
	en: {
		title: "Warp Record Summary", delay: "Official data may be delayed by 1–2 hours", recentPools: "Warp totals · Latest banners",
		recentFive: "Recent 5-Stars", warped: "Warped", older: "Earlier records", pity: "Current pity", pull: "pulls",
		obtained: "Obtained", saved: "Archived since", empty: "No saved 5-Star records", continued: "continued",
		history: "Saved 5-Stars", lastSync: "Last synced", totalPulls: "Total pulls", upRate: "UP win rate",
		averageUp: "Average pulls per UP", averageFive: "Average 5-Star pity", total: "Total", bannerRecords: "Banner records"
	}
} as const;

type SameKeys<T extends Record<string, Record<string, string>>> = {
	[L in keyof T]: Record<keyof T[keyof T], string>;
};

const commandCopyContract: SameKeys<typeof OFFICIAL_WARP_COMMAND_COPY> = OFFICIAL_WARP_COMMAND_COPY;
const canvasCopyContract: SameKeys<typeof OFFICIAL_WARP_CANVAS_COPY> = OFFICIAL_WARP_CANVAS_COPY;
const poolCopyContract: SameKeys<typeof OFFICIAL_WARP_POOL_LABELS> = OFFICIAL_WARP_POOL_LABELS;
void commandCopyContract;
void canvasCopyContract;
void poolCopyContract;

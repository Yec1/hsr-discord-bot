import { buildCardPoolCanvas } from "@/utilities/canvas/cardPoolCard";
import { buildHSRDailyCard } from "@/utilities/canvas/dailyCard";
import { buildHSRRedeemCards } from "@/utilities/canvas/redeemCard";
import { createTranslator, type BotLocale } from "@/utilities/core/i18n";

const locales: BotLocale[] = ["tw", "cn", "en"];

describe("localized Canvas renderers", () => {
	it.each(locales)("renders daily, redeem, and card-pool PNGs in %s", async locale => {
		const reward = { name: "Reward", count: 1 };
		const [daily, redeemPages, cardPool] = await Promise.all([
			buildHSRDailyCard({
				locale,
				uid: "800000001",
				nickname: "Player",
				status: "success",
				totalDays: 1,
				month: 9,
				todayReward: reward,
				nextRewards: [reward, reward, reward]
			}),
			buildHSRRedeemCards({
				uid: "800000001",
				nickname: "Player",
				codes: [{ code: "TESTCODE", status: "success" }]
			}, locale),
			buildCardPoolCanvas({
				cur_game_version: "4.0",
				avatar_card_pool_list: [{
					id: "role",
					type: "CardPoolRole",
					version: "4.0",
					time_info: { start_ts: "1", end_ts: "0", now: "2" },
					avatar_list: [],
					equip_list: []
				}],
				equip_card_pool_list: []
			}, locale)
		]);

		for (const image of [daily, ...redeemPages, cardPool]) {
			expect(image.subarray(1, 4).toString()).toBe("PNG");
			expect(image.length).toBeGreaterThan(1_000);
		}
	});

	it("exposes distinct visible copy bundles without cross-language fallback", () => {
		const titles = locales.map(locale => createTranslator(locale)("cardPool_Title"));
		expect(titles).toEqual(["躍遷活動一覽", "跃迁活动一览", "Warp Event Overview"]);
		expect(createTranslator("en")("redeem_NoNewCodes")).toBe("No new redeem codes");
		expect(createTranslator("cn")("profile_LevelShort", { level: 80 })).toBe("等级 80");
	});
});

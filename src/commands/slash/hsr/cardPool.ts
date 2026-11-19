import {
	AttachmentBuilder,
	ChatInputCommandInteraction,
	SlashCommandBuilder
} from "discord.js";
import { getHsrRegion, HTTPRequest } from "@yeci226/hoyoapi";
import {
	autoRefreshCookie,
	getUserCookie,
	getUserUid
} from "@/utilities/index.js";
import {
	buildCardPoolCanvas,
	type CardPoolData
} from "@/utilities/canvas/cardPoolCard.js";
import { database } from "@/index.js";
import type { TranslationFunction } from "@/types/index.js";
import {
	resolveBotLocale,
	toHoyoLabLocale,
	type BotLocale
} from "@/utilities/core/i18n.js";
import {
	prepareCardPoolDataForDisplay,
	resolveCardPoolData
} from "@/utilities/hsr/cardPoolCache.js";

const API_URL =
	"https://sg-act-public-api.hoyolab.com/event/game_record/hkrpg/api/get_act_calender";

async function fetchCardPools(cookie: string, lang: string, uid: string) {
	return new HTTPRequest(cookie)
		.setLang(lang)
		.setDs()
		.setReferer("https://act.hoyolab.com/")
		.setQueryParams({ server: getHsrRegion(Number(uid)), role_id: uid })
		.send(API_URL, "GET", 60);
}

export default {
	data: new SlashCommandBuilder()
		.setName("cardpool")
		.setDescription("Show all current and upcoming warp pools")
		.setNameLocalizations({ "zh-TW": "卡池" })
		.setDescriptionLocalizations({
			"zh-TW": "一次顯示全部當期與預告躍遷卡池"
		}),

	async execute(
		interaction: ChatInputCommandInteraction,
		tr: TranslationFunction,
		preferredLocale?: BotLocale
	): Promise<void> {
		await interaction.deferReply();
		const locale = resolveBotLocale(preferredLocale, interaction.locale);
		const lang = toHoyoLabLocale(locale);

		try {
			const [initialCookie, uid] = await Promise.all([
				getUserCookie(interaction.user.id, 0),
				getUserUid(interaction.user.id, 0)
			]);
			const hasAuthenticatedAccount = Boolean(initialCookie && uid);
			const resolved = await resolveCardPoolData({
				db: database,
				lang,
				hasAuthenticatedAccount,
				fetcher: async () => {
					if (!initialCookie || !uid) {
						throw new Error(tr("error_NoAccount"));
					}

					let cookie = initialCookie;
					let result = await fetchCardPools(cookie, lang, uid);
					if (
						result.response.retcode === -10001 ||
						result.response.retcode === 10001
					) {
						const refreshed = await autoRefreshCookie(
							interaction.user.id,
							0,
							cookie
						);
						if (refreshed.success) {
							cookie =
								(await getUserCookie(interaction.user.id, 0)) || cookie;
							result = await fetchCardPools(cookie, lang, uid);
						}
					}

					if (result.response.retcode !== 0 || !result.response.data) {
						throw new Error(
							result.response.message ||
								`retcode ${result.response.retcode}`
						);
					}
					return result.response.data as CardPoolData;
				}
			});

			const image = new AttachmentBuilder(
				await buildCardPoolCanvas(
					prepareCardPoolDataForDisplay(resolved.data) as CardPoolData,
					locale
				),
				{
					name: "card-pools.png"
				}
			);
			await interaction.editReply({
				files: [image]
			});
		} catch (error) {
			console.error("[CardPool] Failed to resolve card pools:", error);
			await interaction.editReply(
				tr("cardPool_FetchFailed", {
					error: (error as Error).message
				})
			);
		}
	}
};

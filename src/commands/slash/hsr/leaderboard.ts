import {
	ChatInputCommandInteraction,
	SlashCommandBuilder,
	EmbedBuilder,
	ActionRowBuilder
} from "discord.js";
import { getSelectMenu } from "@/utilities/hsr/selectmenu.js";
import { acknowledgeIfSlow } from "@/utilities/hsr/leaderboardReply.js";
import type { TranslationFunction } from "@/types/index.js";

export default {
	data: new SlashCommandBuilder()
		.setName("leaderboard")
		.setDescription("View the relic score leaderboard for each character")
		.setNameLocalizations({
			"zh-TW": "排行榜"
		})
		.setDescriptionLocalizations({
			"zh-TW": "查看每個角色的遺器評分排行榜"
		}),
	/**
	 *
	 * @param {ChatInputCommandInteraction} interaction
	 * @param {TranslationFunction} tr
	 */
	async execute(
		interaction: ChatInputCommandInteraction,
		tr: TranslationFunction
	): Promise<void> {
		// The menus come from local data in a few ms: answer with one reply instead of
		// defer + "Searching" edit + final edit (three serial Discord round trips).
		// An empty or missing LeaderBoard also gives no menus, so one check covers both cases.
		const menus = getSelectMenu(interaction, tr, "leaderboard");
		menus.catch(() => {});
		await acknowledgeIfSlow(interaction, menus, () => interaction.deferReply());
		const send = (payload: any) =>
			interaction.deferred
				? interaction.editReply(payload)
				: interaction.reply(payload);

		try {
			const selectMenus = await menus;

			if (selectMenus.length === 0) {
				await send({
					embeds: [
						new EmbedBuilder()
							.setTitle(tr("leaderboard_NoData"))
							.setColor("#E76161")
							.setThumbnail(
								"https://cdn.discordapp.com/attachments/1057244827688910850/1149967646884905021/1689079680rzgx5_icon.png"
							)
					],
					components: []
				});
				return;
			}

			await send({
				embeds: [],
				components: selectMenus.map(selectMenu => {
					return new ActionRowBuilder().addComponents(selectMenu);
				}) as any
			});
		} catch (error) {
			console.error("Leaderboard error:", error);
			await send({
				embeds: [
					new EmbedBuilder()
						.setTitle(tr("Error"))
						.setDescription(
							`\`${(error as Error).message || error}\``
						)
						.setColor("#E76161")
						.setThumbnail(
							"https://cdn.discordapp.com/attachments/1057244827688910850/1149967646884905021/1689079680rzgx5_icon.png"
						)
				],
				components: []
			}).catch(() => {});
			// nothing reached the user (expired interaction): fail the command, as a failed defer did
			if (!interaction.replied && !interaction.deferred) throw error;
		}
	}
};

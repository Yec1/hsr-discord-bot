import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";
import { handleForgottenHallDraw } from "@/utilities/hsr/forgottenhall.js";
import { getRandomColor, withUserHSRRequest } from "@/utilities/index.js";
import { EmbedBuilder } from "discord.js";
import type { TranslationFunction } from "@/types/index.js";

const modeMap: Record<string, number> = {
	peak: 4,
	shadow: 3,
	story: 2
};
const timeMap: Record<string, number> = {
	end: 2
};

export default {
	data: new SlashCommandBuilder()
		.setName("forgottenhall")
		.setDescription("View memories in Forgotten Hall")
		.setNameLocalizations({
			"zh-TW": "忘卻之庭紀錄"
		})
		.setDescriptionLocalizations({
			"zh-TW": "查看忘卻之庭的回憶紀錄"
		})
		.addStringOption(option =>
			option
				.setName("mode")
				.setDescription("...")
				.setNameLocalizations({
					"zh-TW": "模式"
				})
				.setDescriptionLocalizations({
					"zh-TW": "..."
				})
				.setRequired(true)
				.addChoices(
					{
						name: "Memory of Chaos",
						name_localizations: {
							"zh-TW": "渾沌回憶"
						},
						value: "normal"
					},
					{
						name: "Pure Fiction",
						name_localizations: {
							"zh-TW": "虛構敘事"
						},
						value: "story"
					},
					{
						name: "Apocalyptic Shadow",
						name_localizations: {
							"zh-TW": "末日幻影"
						},
						value: "shadow"
					},
					{
						name: "Anomaly Arbitration",
						name_localizations: {
							"zh-TW": "異相仲裁"
						},
						value: "peak"
					}
				)
		)
		.addStringOption(option =>
			option
				.setName("time")
				.setDescription("...")
				.setNameLocalizations({
					"zh-TW": "時間"
				})
				.setDescriptionLocalizations({
					"zh-TW": "..."
				})
				.setRequired(false)
				.addChoices(
					{
						name: "Live",
						name_localizations: {
							"zh-TW": "本期"
						},
						value: "live"
					},
					{
						name: "End",
						name_localizations: {
							"zh-TW": "上期"
						},
						value: "end"
					}
				)
		)
		.addStringOption(option =>
			option
				.setName("account")
				.setDescription("...")
				.setNameLocalizations({
					"zh-TW": "帳號"
				})
				.setRequired(false)
				.setAutocomplete(true)
		)
		.addUserOption(option =>
			option
				.setName("user")
				.setDescription("...")
				.setNameLocalizations({
					"zh-TW": "使用者"
				})
				.setDescriptionLocalizations({
					"zh-TW": "..."
				})
				.setRequired(false)
		),

	/**
	 *
	 * @param {ChatInputCommandInteraction} interaction
	 * @param {TranslationFunction} tr
	 */
	async execute(
		interaction: ChatInputCommandInteraction,
		tr: TranslationFunction
	): Promise<void> {
		const targetUser =
			interaction.options.getUser("user") || interaction.user;
		const accountIndex = interaction.options.getString("account") || "0";
		const mode = modeMap[interaction.options.getString("mode") || ""] || 1;
		const time = timeMap[interaction.options.getString("time") || ""] || 1;

		await interaction.deferReply();
		await interaction.editReply({
			embeds: [
				new EmbedBuilder()
					.setTitle(tr("Searching"))
					.setColor(getRandomColor() as any)
					.setThumbnail(
						"https://cdn.discordapp.com/attachments/1231256542419095623/1246723955084099678/Bailu.png"
					)
			]
			// withResponse: true
		});

		handleForgottenHallDraw(
			interaction,
			tr,
			targetUser,
			mode,
			time,
			() =>
				withUserHSRRequest(
					{
						interaction,
						tr,
						userId: targetUser.id,
						accountIndex: parseInt(accountIndex)
					},
					async hsr => ({
						res: (await hsr.record.forgottenHall(mode, time)) as any,
						uid: hsr.uid?.toString() || ""
					})
				)
		);
	}
};

// src/commands/slash/hsr/profilebg.ts
// 讓使用者選擇個人簡介的背景圖

import {
	ChatInputCommandInteraction,
	SlashCommandBuilder,
	ActionRowBuilder,
	StringSelectMenuBuilder,
	EmbedBuilder
} from "discord.js";
import type { TranslationFunction } from "@/types/index.js";
import {
	getBgPool,
	setUserBgPref,
	refreshBgWallpapers
} from "@/utilities/hsr/wallpaperManager.js";

export default {
	data: new SlashCommandBuilder()
		.setName("profilebg")
		.setDescription("Set your profile background image")
		.setNameLocalizations({
			"zh-TW": "簡介背景"
		})
		.setDescriptionLocalizations({
			"zh-TW": "設定你的個人簡介背景圖片"
		}),

	async execute(
		interaction: ChatInputCommandInteraction,
		tr: TranslationFunction
	) {
		await interaction.deferReply({ ephemeral: true });

		// Ensure the pool is populated
		let pool = await getBgPool();
		if (pool.length === 0) {
			await refreshBgWallpapers();
			pool = await getBgPool();
		}

		if (pool.length === 0) {
			await interaction.editReply({
				embeds: [
					new EmbedBuilder()
						.setColor("#E76161")
						.setDescription(tr("profile_BackgroundNoImages"))
				]
			});
			return;
		}

		// Build select menu options (max 25)
		const options = [
			{
				label: tr("profile_BackgroundRandom"),
				value: "random",
				description: tr("profile_BackgroundRandomDesc")
			},
			...pool.slice(0, 24).map((article, i) => ({
				label: article.title.length > 100
					? article.title.slice(0, 97) + "..."
					: article.title,
				value: `fixed:${i}`,
				description: tr("profile_BackgroundFixedDesc")
			}))
		];

		await interaction.editReply({
			embeds: [
				new EmbedBuilder()
					.setColor("#7B8CDE")
					.setTitle(tr("profile_BackgroundSelectTitle"))
					.setDescription(tr("profile_BackgroundSelectDesc"))
						.setImage(pool[0]?.url ?? null)
			],
			components: [
				new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
					new StringSelectMenuBuilder()
						.setCustomId(`profilebg_select:${interaction.user.id}`)
						.setPlaceholder(tr("profile_BackgroundPlaceholder"))
						.addOptions(options)
				)
			]
		});
	}
};

import {
	MessageFlags,
	SlashCommandBuilder,
	type ChatInputCommandInteraction
} from "discord.js";
import { client, database } from "@/index.js";
import { openMimoSettings } from "@/utilities/mimo/panel.js";
import { getMimoStore } from "@/utilities/mimo/runtime.js";
import { migrateLegacyMimo } from "@/utilities/mimo/migration.js";

export default {
	data: new SlashCommandBuilder()
		.setName("automimo")
		.setDescription(
			"Configure automatic Mimo tasks, rewards and notifications"
		)
		.setNameLocalizations({ "zh-TW": "自動mimo", "zh-CN": "自动mimo" })
		.setDescriptionLocalizations({
			"zh-TW": "設定自動 Mimo 任務、星瓊兌換、獎勵順位與圖片通知",
			"zh-CN": "设置自动 Mimo 任务、星琼兑换、奖励顺序与图片通知"
		})
		.addStringOption(option =>
			option
				.setName("enable")
				.setDescription(
					"Open settings, or disable all your Mimo accounts"
				)
				.setNameLocalizations({ "zh-TW": "開啟", "zh-CN": "开启" })
				.addChoices(
					{
						name: "Open settings",
						name_localizations: {
							"zh-TW": "開啟設定",
							"zh-CN": "打开设置"
						},
						value: "on"
					},
					{
						name: "Disable all",
						name_localizations: {
							"zh-TW": "全部停用",
							"zh-CN": "全部停用"
						},
						value: "off"
					}
				)
		)
		.addStringOption(option =>
			option
				.setName("tag")
				.setDescription("Mention you in notifications")
				.setNameLocalizations({ "zh-TW": "標註", "zh-CN": "标注" })
				.addChoices(
					{ name: "On", value: "true" },
					{ name: "Off", value: "false" }
				)
		),
	async execute(interaction: ChatInputCommandInteraction): Promise<void> {
		if (!interaction.deferred && !interaction.replied)
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const store = getMimoStore(database);
		await migrateLegacyMimo(database, store, interaction.user.id);
		const disable = interaction.options.getString("enable") === "off";
		const tag = interaction.options.getString("tag");
		for (const current of store
			.configs()
			.filter(c => c.owner === interaction.user.id)) {
			if (disable)
				store.state(current.ltuid, { enabled: false, reason: "off" });
			if (tag !== null) {
				const latest = store.get(current.ltuid)!;
				store.save({ ...latest, tag: tag === "true" }, ["tag"], latest);
			}
		}
		if (disable) await database.delete(`autoMimo.${interaction.user.id}`);
		await openMimoSettings(client, interaction, database);
	}
};

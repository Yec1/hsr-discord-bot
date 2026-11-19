import { dailyAwardAt } from "../../../utilities/core/dailyRewards.js";
import {
	ChatInputCommandInteraction,
	SlashCommandBuilder,
	EmbedBuilder,
	MessageFlags
} from "discord.js";
import { getRandomColor, withUserHSRRequest } from "@/utilities/index.js";
import { buildHSRDailyCard } from "@/utilities/canvas/dailyCard.js";
import { claimDaily } from "@/utilities/hsr/dailyClaim.js";
import { database } from "@/index.js";
import { TranslationFunction } from "@/types/index.js";
import { getLegacyAccounts } from "@/utilities/accountStore.js";
import {
	resolveBotLocale,
	type BotLocale
} from "@/utilities/core/i18n.js";

// 类型定义
interface TimeChoice {
	name: string;
	value: string;
}

interface AutoDailyConfig {
	channelId: string;
	guildId?: string;
	tag: string;
	time?: string;
	timeZone?: string;
	notifyType?: "dm" | "channel";
}


const timeChoices: TimeChoice[] = Array.from({ length: 24 }, (_, i) => ({
	name: i < 10 ? `0${i}` : `${i}`,
	value: `${i}`
}));

export default {
	data: new SlashCommandBuilder()
		.setName("daily")
		.setDescription("Daily check-in")
		.setNameLocalizations({
			"zh-TW": "每日簽到"
		})
		.setDescriptionLocalizations({
			"zh-TW": "領取每日簽到獎勵"
		})
		.addStringOption(option =>
			option
				.setName("account")
				.setDescription("...")
				.setNameLocalizations({
					"zh-TW": "帳號"
				})
				.setDescriptionLocalizations({
					"zh-TW": "..."
				})
				.setRequired(false)
				.setAutocomplete(true)
		)
		.addStringOption(option =>
			option
				.setName("autosign")
				.setDescription(
					"Automatic check-in at 10am every morning, messages will be sent wherever command used!"
				)
				.setNameLocalizations({
					"zh-TW": "自動簽到"
				})
				.setDescriptionLocalizations({
					"zh-TW": "每天自動簽到，訊息會在使用指令的地方自動發送！"
				})
				.setRequired(false)
				.addChoices(
					{
						name: "On",
						name_localizations: {
							"zh-TW": "開啟"
						},
						value: "on"
					},
					{
						name: "Off",
						name_localizations: {
							"zh-TW": "關閉"
						},
						value: "off"
					}
				)
		)
		.addStringOption(option =>
			option
				.setName("time")
				.setDescription("Automatic check-in time")
				.setNameLocalizations({
					"zh-TW": "簽到時間"
				})
				.setDescriptionLocalizations({
					"zh-TW": "自動簽到的時間"
				})
				.setRequired(false)
				.addChoices(...timeChoices)
		)
		.addStringOption(option =>
			option
				.setName("tag")
				.setDescription(
					"Whether mark in the automatic check-in, turn on this also turn on the automatic check-in"
				)
				.setNameLocalizations({
					"zh-TW": "標註"
				})
				.setDescriptionLocalizations({
					"zh-TW":
						"是否在自動簽到中標註，開啟這個也相當於開啟了自動簽到"
				})
				.setRequired(false)
				.addChoices(
					{
						name: "On",
						name_localizations: {
							"zh-TW": "開啟"
						},
						value: "true"
					},
					{
						name: "Off",
						name_localizations: {
							"zh-TW": "關閉"
						},
						value: "false"
					}
				)
		),

	/**
	 *
	 * @param {ChatInputCommandInteraction} interaction
	 * @param {TranslationFunction} tr
	 */
	async execute(
		interaction: ChatInputCommandInteraction,
		tr: TranslationFunction,
		preferredLocale?: BotLocale
	): Promise<any> {
		const locale = resolveBotLocale(preferredLocale, interaction.locale);
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const accounts = await getLegacyAccounts(database, interaction.user.id);
		if (accounts.length === 0) {
			return interaction.editReply({
				embeds: [
					new EmbedBuilder()
						.setColor("#E76161")
						.setThumbnail(
							"https://cdn.discordapp.com/attachments/1057244827688910850/1149967646884905021/1689079680rzgx5_icon.png"
						)
						.setTitle(tr("daily_NonAccount"))
						.setDescription(tr("daily_NonAccountDesc"))
				]
			});
		}

		const accountIndex = interaction.options.getString("account") || "0";

		const auto = interaction.options.getString("autosign");
		const time = interaction.options.getString("time");
		const tag = interaction.options.getString("tag");

		if (auto === "off") {
			await database.delete(`autoDaily.${interaction.user.id}`);
			return interaction.editReply({
				embeds: [
					new EmbedBuilder()
						.setColor("#E76161")
						.setTitle(tr("autoDaily_Off"))
						.setThumbnail(
							"https://media.discordapp.net/attachments/1057244827688910850/1120715314678730832/kuru.gif"
						)
				]
			});
		} else if (time || tag || auto === "on") {
			const existingConfig = (await database.get(
				`autoDaily.${interaction.user.id}`
			)) as AutoDailyConfig | null;

			const guildId = interaction.guildId ?? existingConfig?.guildId;
			const autoDailyConfig: AutoDailyConfig = {
				channelId: interaction.channel!.id,
				...(guildId ? { guildId } : {}),
				tag: tag || existingConfig?.tag || "false",
				time: time || existingConfig?.time || "13",
				notifyType:
					existingConfig?.notifyType === "dm" ? "dm" : "channel"
			};

			if (existingConfig?.timeZone) {
				autoDailyConfig.timeZone = existingConfig.timeZone;
			}

			await database.set(
				`autoDaily.${interaction.user.id}`,
				autoDailyConfig
			);

			return interaction.editReply({
				embeds: [
					new EmbedBuilder()
						.setColor("#A2CDB0")
						.setTitle(tr("autoDaily_On"))
						.setDescription(
							tr("autoDaily_Time", {
								time:
									"`" +
									(autoDailyConfig.time || "13") +
									":00`"
							}) +
								"\n" +
								tr("autoDaily_Tag", {
									z:
										autoDailyConfig.tag === "true"
											? "`" + tr("True") + "`"
											: "`" + tr("False") + "`"
								})
						)
						.setThumbnail(
							"https://media.discordapp.net/attachments/1057244827688910850/1120715314678730832/kuru.gif"
						)
				]
			});
		}

		const dailyResult = await withUserHSRRequest(
			{
				interaction,
				tr,
				userId: interaction.user.id,
				accountIndex: parseInt(accountIndex)
			},
			hsr => claimDaily(hsr as any)
		);
		if (!dailyResult) return;
		const { info, reward, rewards, res, uid: hsrUid } = dailyResult;

		if (res.code === -5003)
			return interaction.editReply({
				embeds: [
					new EmbedBuilder()
						.setColor("#E76161")
						.setTitle(tr("daily_Signed"))
				]
			});

		const idx = info.total_sign_day - 1;
		const ystSign = dailyAwardAt(info, rewards, -1);
		const todaySign = dailyAwardAt(info, rewards);
		const nextSigns = [1, 2, 3].map(offset => dailyAwardAt(info, rewards, offset));
		const mkReward = (r: any) => r ? { name: r.name, count: r.cnt, icon: r.icon } : undefined;

		let cardFile: { attachment: Buffer; name: string } | null = null;
		try {
			const buf = await buildHSRDailyCard({
				locale,
				uid: hsrUid,
				nickname: interaction.user.displayName || tr("autoDaily_Fallback"),
				status: "success",
				totalDays: info.total_sign_day,
				month: reward.month,
                signDate: info.today,
				signCntMissed: info.sign_cnt_missed,
				...(ystSign ? { yesterdayReward: { ...mkReward(ystSign)!, claimed: idx > 0 } } : {}),
				todayReward: mkReward(todaySign),
				nextRewards: [mkReward(nextSigns[0]), mkReward(nextSigns[1]), mkReward(nextSigns[2])],
				labelMonthCumulativeDays: tr("card_MonthCumulativeDays").replace("<month>", String(reward.month)),
				labelMissedDays: tr("card_MissedDays"),
				labelDays: [tr("card_Yesterday"), tr("card_Today"), tr("card_Tomorrow"), tr("card_DayAfterTomorrow"), tr("card_TwoDaysAfterTomorrow")],
				labelClaimed: tr("card_Claimed"),
				labelMissed: tr("card_Missed"),
				labelCheckedIn: tr("card_CheckedIn"),
			});
			cardFile = { attachment: buf, name: "daily-hsr.png" };
		} catch (e) {
			// fall through to embed-only reply
		}

		if (cardFile) {
			const { AttachmentBuilder } = await import("discord.js");
			const file = new AttachmentBuilder(cardFile.attachment, { name: cardFile.name });
			interaction.editReply({ files: [file] });
		} else {
			interaction.editReply({
				embeds: [
					new EmbedBuilder()
						.setColor("#A2CDB0")
						.setTitle(tr("daily_SignSuccess"))
						.setThumbnail(todaySign?.icon || null)
						.setDescription(
							todaySign ? tr("daily_Description", { a: `**${todaySign.name}** x${todaySign.cnt}` }) : null
						)
						.addFields(
							{
								name: tr("daily_Month"),
								value: `\`${reward.month}\` 月`,
								inline: true
							},
							{
								name: tr("daily_SignedDay", { z: `\`${info.total_sign_day}\`` }),
								value: "\u200b",
								inline: true
							},
							{
								name: tr("daily_MissedDay", { z: `\`${info.sign_cnt_missed}\`` }),
								value: "\u200b",
								inline: true
							}
						)
				]
			});
		}
	}
};

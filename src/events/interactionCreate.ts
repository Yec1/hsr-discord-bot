import { handleSettingPanel } from "../utilities/mimo/panelUi.js";
import { handleSimulatorInteraction } from "../utilities/hsr/simulator/discord.js";
import { trackCommand } from "../telemetry.js";
import { isNewsInteraction } from "../utilities/news/wizard.js";
import { client, database, commands } from "@/index.js";
import {
	ApplicationCommandOptionType,
	Events,
	EmbedBuilder,
	Interaction,
	ContextMenuCommandInteraction,
	ChatInputCommandInteraction,
	MessageFlags
} from "discord.js";
import { createTranslator, resolveBotLocale } from "@/utilities/core/i18n.js";
import Logger from "@/utilities/core/logger.js";
import { getUserLang, replyOrfollowUp } from "@/utilities/index.js";
import { loadConfig } from "@/utilities/core/config.js";
import { createWebhookClient } from "@/utilities/core/webhook.js";
import { drainPendingLogins } from "@/utilities/webhookLogin.js";
const config = loadConfig();
const webhook = createWebhookClient(config.CMDWEBHOOK);

client.on(Events.InteractionCreate, async (interaction: Interaction) => {
	if (
		interaction.isMessageComponent?.() &&
		interaction.customId.startsWith("mimoui:")
	) {
		await handleSettingPanel(interaction);
		return;
	}
	if (await handleSimulatorInteraction(interaction)) return;
	if (
		"customId" in interaction &&
		typeof interaction.customId === "string" &&
		isNewsInteraction(interaction.customId)
	)
		return;
	const isNewsCommand =
		interaction.isChatInputCommand?.() &&
		["news", "automimo"].includes(interaction.commandName);
	if (isNewsCommand && !interaction.deferred && !interaction.replied) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
	}
	const savedLocale = await getUserLang(interaction.user.id);
	const locale = resolveBotLocale(savedLocale, interaction.locale);
	const tr = createTranslator(locale);
	if (
		"isMessageComponent" in interaction &&
		interaction.isMessageComponent() &&
		interaction.customId.startsWith("official_warp_")
	) {
		const warpCommand = commands.slash.get("warp") as any;
		try {
			await warpCommand?.handleOfficialWarpComponent(interaction);
		} catch (error) {
			console.error("Official warp interaction failed:", error);
			await replyOrfollowUp(interaction, {
				content: tr("DrawError"),
				flags: MessageFlags.Ephemeral
			});
		}
		return;
	}

	if (interaction.isCommand()) {
		const command = commands.slash.get(interaction.commandName);
		if (!command)
			return interaction.followUp({
				content: tr("error_GenericRetry"),
				flags: MessageFlags.Ephemeral
			});

		const args: any[] = [];

		for (let option of (interaction as any).options.data) {
			if (option.type === ApplicationCommandOptionType.Subcommand) {
				if (option.name) args.push(option.name);
				option.options?.forEach((x: any) => {
					if (x.value) args.push(x.value);
				});
			} else if (option.value) args.push(option.value);
		}

		try {
			// Drain any pending web-logins from Supabase before every command.
			// Fast no-op when Supabase is unconfigured or queue is empty.
			if (
				!isNewsCommand ||
				(interaction.isChatInputCommand() &&
					interaction.commandName === "automimo")
			)
			{
				// Wait at most 1s; the drain keeps running in the background
				// and a late rejection is swallowed.
				const drain = Promise.resolve().then(() =>
					drainPendingLogins(interaction.user.id)
				);
				drain.catch(() => {});
				let timer: ReturnType<typeof setTimeout> | undefined;
				await Promise.race([
					drain,
					new Promise<void>(resolve => {
						timer = setTimeout(resolve, 1000);
					})
				]);
				clearTimeout(timer);
			}
		} catch {
			// Never block a command on a queue read failure.
		}

		try {
			await trackCommand(interaction, async () =>
				command.execute(
					interaction as ChatInputCommandInteraction,
					tr as any,
					locale
				)
			);

			if (
				(interaction.member?.roles as any)?.cache?.has(
					"1012968415964704768"
				) &&
				!(await database.has(`${interaction.user.id}.premium`))
			)
				await database.set(`${interaction.user.id}.premium`, true);

			const time = `花費 ${(
				(Date.now() - interaction.createdTimestamp) /
				1000
			).toFixed(2)} 秒`;

			new Logger("指令").command(
				`${interaction.user.displayName}(${interaction.user.id}) 執行 ${command.data.name} - ${time}`
			);

			// if (
			// 	(await db.get(`${interaction.user.id}.premium`)) != true &&
			// 	Math.floor(Math.random() * 100) < 10
			// ) {
			// 	await interaction.withResponse().catch(() => {});
			// 	interaction.followUp({
			// 		embeds: [
			// 			new EmbedBuilder()
			// 				.setColor("#A6FFA6")
			// 				.setDescription(
			// 					"## 星穹鐵道迎來二周年魔儲與你一同慶祝！\n" +
			// 						"## 🔶 購買遐蝶組合包，即可獲得組合包加碼贈送的福利\n" +
			// 						"賣場新增3個組合包品項，每個組合包都有額外贈送商品，還可以參加抽獎\n" +
			// 						"## 🔶 註冊新會員即領折價券\n" +
			// 						"4/9~4/29期間註冊成為魔儲會員，帳號內就會獲得一張鐵道賣場專用的百元折價券\n" +
			// 						"記得要用我的推薦碼【yeci】喔！！\n" +
			// 						"還有幸運骰子的超多精美獎品要送給大家，趕快點擊下面的連結去看看吧～\n" +
			// 						"https://www.mepay.com.tw/HonkaiStarRail?code=yeci\n\n" +
			// 						"---\n" +
			// 						"✨ 製作 BOT 不容易，如果覺得這些資訊有幫助，也歡迎在消費時選擇支持我喔，感謝大家的支持 ❤️\n\n" +
			// 						"## [前往 MEPay 魔儲](https://www.mepay.com.tw/auth?rcode=yeci)"
			// 				)
			// 				.setImage(
			// 					"https://media.discordapp.net/attachments/1231256542419095623/1359821836388532244/2c0c529c0a62dec0.png?ex=67f8e046&is=67f78ec6&hm=6fe169a79815f9d42b42dc620ecaab5b09c612475452a0dd7e7532993045ec21&=&format=webp&quality=lossless&width=960&height=960"
			// 				)
			// 		],
			// 		flags: MessageFlags.Ephemeral
			// 	});
			// }

			if (webhook)
				void webhook
					.send({
						embeds: [
							new EmbedBuilder()
								.setTimestamp()
								.setAuthor({
									iconURL: interaction.user.displayAvatarURL({
										size: 4096
									}),
									name: `${interaction.user.username} - ${interaction.user.id}`
								})
								.setThumbnail(
									interaction.guild?.iconURL({
										size: 4096
									}) || null
								)
								.setDescription(
									`\`\`\`${interaction.guild?.name} - ${interaction.guild?.id}\`\`\``
								)
								.addFields({
									name: command.data.name,
									value: `${
										((interaction as any).options as any)
											?._subcommand
											? `> ${((interaction as any).options as any)._subcommand}`
											: "\u200b"
									}`,
									inline: true
								})
						]
					})
					.catch(console.error);
		} catch (e) {
			console.error(e);
			new Logger("指令").error(`錯誤訊息：${(e as Error).message}`);
			await replyOrfollowUp(interaction, {
				content: tr("error_GenericRetry"),
				flags: MessageFlags.Ephemeral
			});
		}
	} else if (interaction.isContextMenuCommand()) {
		const contextMenuInteraction =
			interaction as ContextMenuCommandInteraction;
		const command = commands.slash.get(contextMenuInteraction.commandName);
		if (!command) return;
		try {
			await trackCommand(interaction, async () =>
				command.execute(contextMenuInteraction, tr, locale)
			);
		} catch (e) {
			new Logger("指令").error(`錯誤訊息：${(e as Error).message}`);
			await replyOrfollowUp(interaction, {
				content: tr("error_GenericRetry"),
				flags: MessageFlags.Ephemeral
			});
		}
	}
	return;
});

import { Message, EmbedBuilder } from "discord.js";
import { ActionRowBuilder, StringSelectMenuBuilder } from "discord.js";
import { client, database } from "@/index.js";
import emoji from "@/assets/emoji.js";
import type { TranslationFunction } from "@/types/index.js";
import {
	getLegacyAccounts,
	loadAccounts
} from "@/utilities/accountStore.js";

interface AutoDaily {
	time: string;
}

interface AutoNotify {
	stamina: string;
}

function parseCookieMap(cookie: string): Record<string, string> {
	const map: Record<string, string> = {};
	for (const part of cookie.split(";")) {
		const [k, ...rest] = part.trim().split("=");
		if (k && rest.length > 0) map[k.trim()] = rest.join("=").trim();
	}
	return map;
}

export default {
	name: "detail",
	/**
	 *
	 * @param {Message} message
	 * @param {String[]} args
	 */
	execute: async (message: Message, args: string[], tr: TranslationFunction) => {
		const id = args[0];

		if (!id) {
			return message.reply({
				content: tr("message_DetailUserIdRequired")
			});
		}

		const exists = await database.has(`${id}`);
		if (!exists)
			return message.reply({
				content: tr("message_DetailNoData", { id })
			});

		const user = await client.users.fetch(id);
		const daily = (await database.get(`autoDaily.${id}`)) as AutoDaily;
		const notify = (await database.get(`autoNotify.${id}`)) as AutoNotify;

		// Load accounts via the new hoyolabs format (with legacy migration fallback)
		const store = await loadAccounts(database, id);
		const hoyolabs = store.hoyolabs;

		// Reuse the compatibility projection so legacy ordering remains stable.
		const flatAccounts = await getLegacyAccounts(database, id);

		const hasAccounts = flatAccounts.length > 0;

		const cookieKeys = ["ltoken_v2", "ltuid_v2", "cookie_token_v2", "account_mid_v2"];

		// Build embed fields: group by hoyolab account, then list characters
		const accountFields = hoyolabs.length === 0
			? [{ name: tr("message_DetailNoAccount"), value: "\u200b", inline: true }]
			: hoyolabs.flatMap(h => {
				const cookieMap = parseCookieMap(h.cookie);
				const hoyolabHeader = {
					name: `__${tr("message_DetailHoyoAccount")}__: \`${h.ltuid_v2}\`${h.hoyolabName ? ` (${h.hoyolabName})` : ""}${h.invalid ? " ❌" : ""}`,
					value: cookieKeys
						.filter(k => cookieMap[k])
						.map(k => `**${k}**: \`${cookieMap[k]}\``)
						.join("\n") || tr("message_DetailNoCookie"),
					inline: false
				};
				const charFields = h.characters.length === 0
					? [{ name: `　${tr("message_DetailNoCharacters")}`, value: "\u200b", inline: false }]
					: h.characters.map(c => ({
						name: `　└ ${emoji.avatarIcon} ${c.uid}${c.nickname ? ` - ${c.nickname}` : ""}${c.invalid ? " ❌" : ""}`,
						value: c.region_name
							? tr("message_DetailRegion", { region: c.region_name })
							: (c.region ?? tr("message_DetailUnknownRegion")),
						inline: true
					}));
				return [hoyolabHeader, ...charFields];
			});

		return message.reply({
			embeds: [
				new EmbedBuilder()
					.setTitle(user.username)
					.setThumbnail(user.displayAvatarURL())
					.addFields(
						{
							name: tr("message_DetailAutoDaily"),
							value: `${daily ? daily?.time : tr("message_DetailDisabled")}`,
							inline: true
						},
						{
							name: tr("message_DetailAutoNotify"),
							value: `${notify ? notify?.stamina : tr("message_DetailDisabled")}`,
							inline: true
						}
					)
					.addFields(...accountFields)
			],
			components: hasAccounts
				? [
						new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
							new StringSelectMenuBuilder()
								.setCustomId("account_EditAccountSelect")
								.setPlaceholder(tr("message_DetailEditAccount"))
								.setMinValues(1)
								.setMaxValues(1)
								.addOptions(
									...flatAccounts.map((account, index) => ({
										label: `${account.uid}${account.nickname ? ` - ${account.nickname}` : ""}`,
										value: `${index}`
									}))
								)
						),
						new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
							new StringSelectMenuBuilder()
								.setCustomId("account_SetUserCookieSelect")
								.setPlaceholder(tr("message_DetailSetCookie"))
								.setMinValues(1)
								.setMaxValues(1)
								.addOptions(
									...flatAccounts.map((account, index) => ({
										label: `${account.uid}${account.nickname ? ` - ${account.nickname}` : ""}`,
										value: `${index}`
									}))
								)
						)
					]
				: []
		});
	}
};

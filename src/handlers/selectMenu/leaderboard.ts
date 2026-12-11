import {
	ActionRowBuilder,
	EmbedBuilder,
	StringSelectMenuBuilder,
	StringSelectMenuInteraction
} from "discord.js";
import { database } from "@/index.js";
import emoji from "@/assets/emoji.js";
import { getResolvedUserLocale } from "@/utilities/index.js";
import { getSelectMenu } from "@/utilities/hsr/selectmenu.js";
import { loadCharacterNamesData } from "@/utilities/hsr/jsonManager.js";
import { acknowledgeIfSlow } from "@/utilities/hsr/leaderboardReply.js";
import type { TranslationFunction } from "@/types/index.js";
import type { LeaderboardData } from "@/types/selectMenu.js";

const imageHeader =
	"https://raw.githubusercontent.com/Mar-7th/StarRailRes/master/";

export async function handleLeaderboard(
	interaction: StringSelectMenuInteraction,
	tr: TranslationFunction,
	value: string
): Promise<void> {
	// Built from local data in a few ms: answer with one update instead of a "Searching"
	// update followed by an edit (two serial Discord round trips plus a GitHub download).
	const payload = buildLeaderboardEntry(interaction, tr, value);
	payload.catch(() => {});
	await acknowledgeIfSlow(interaction, payload, () => interaction.deferUpdate());
	let result: Awaited<typeof payload>;
	try {
		result = await payload;
	} catch (error) {
		// let the select-menu error path edit the message, as it did after the old "Searching" update
		if (!interaction.deferred && !interaction.replied)
			await interaction.deferUpdate().catch(() => {});
		throw error;
	}
	await (interaction.deferred
		? interaction.editReply(result)
		: interaction.update(result));
}

async function buildLeaderboardEntry(
	interaction: StringSelectMenuInteraction,
	tr: TranslationFunction,
	value: string
) {
	const leaderboardData: LeaderboardData = (await database.get(
		`LeaderBoard.${value}`
	)) ?? {
		id: "",
		score: [],
		element: { color: "" },
		icon: ""
	};
	const firstPlace = leaderboardData.score[0];
	const locale = await getResolvedUserLocale(
		interaction.user.id,
		interaction.locale
	);
	// Same StarRailRes index_min/{cht,cn,en}/characters.json, from the on-disk copy jsonManager
	// keeps (refreshed every 24 h) instead of downloading it from GitHub on every pick.
	const characterNames = (await loadCharacterNamesData(locale)) || {};
	const selectMenus = await getSelectMenu(
		interaction as any,
		tr,
		"leaderboard"
	);
	const embedTitle = `${emoji.crown} \`${firstPlace?.nickname || ""}\` ${
		firstPlace?.uid || ""
	} • ${tr("leaderboard_Score", { z: `${firstPlace?.score || 0}` })}`;
	const embedDescription =
		leaderboardData.score.length > 1
			? leaderboardData.score
					.slice(1)
					.map(
						(item, index) =>
							`**${index + 2}.** \`${item.nickname}\` ${
								item.uid
							} • ${tr("leaderboard_Score", { z: `${item.score}` })}`
					)
					.join("\n")
			: `\`${tr("None")}\``;

	return {
		embeds: [
			new EmbedBuilder()
				.setColor(leaderboardData.element.color as any)
				.setAuthor({
					iconURL: firstPlace?.avatar.startsWith("http")
						? firstPlace.avatar
						: `${imageHeader}${firstPlace?.avatar || ""}`,
					name: tr("leaderboard_Title", {
						z:
							characterNames[leaderboardData.id]?.name === "{NICKNAME}"
								? tr("MainCharacter")
								: characterNames[leaderboardData.id]?.name || ""
					})
				})
				.setThumbnail(
					leaderboardData.icon.startsWith("http")
						? leaderboardData.icon
						: `${imageHeader}${leaderboardData.icon}`
				)
				.setTitle(embedTitle)
				.addFields({ name: "\u200b", value: "\u200b", inline: false })
				.setDescription(embedDescription)
		],
		components: selectMenus.map(selectMenu =>
			new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(selectMenu)
		)
	};
}

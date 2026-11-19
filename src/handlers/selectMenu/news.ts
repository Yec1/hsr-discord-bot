import {
	ActionRowBuilder,
	EmbedBuilder,
	StringSelectMenuBuilder,
	StringSelectMenuInteraction
} from "discord.js";
import {
	getRandomColor,
	getResolvedUserLocale
} from "@/utilities/index.js";
import { toHoyoLabLocale } from "@/utilities/core/i18n.js";
import {
	getNewsList,
	getPostFull,
	parsePostContent
} from "@/utilities/news.js";
import type { TranslationFunction } from "@/types/index.js";
import type { NewsData, PostData } from "@/types/selectMenu.js";

const searchingThumbnail =
	"https://cdn.discordapp.com/attachments/1231256542419095623/1246723955084099678/Bailu.png";

function formatNewsDate(date: Date, locale: "tw" | "cn" | "en"): string {
	return new Intl.DateTimeFormat(
		locale === "tw" ? "zh-TW" : locale === "cn" ? "zh-CN" : "en-US",
		{ year: "numeric", month: "numeric", day: "numeric", timeZone: "UTC" }
	).format(date);
}

export async function handleNews(
	interaction: StringSelectMenuInteraction,
	tr: TranslationFunction,
	value: string
): Promise<void> {
	const locale = await getResolvedUserLocale(
		interaction.user.id,
		interaction.locale
	);
	const apiLocale = toHoyoLabLocale(locale);
	await interaction.update({
		embeds: [
			new EmbedBuilder()
				.setTitle(tr("Searching"))
				.setColor(getRandomColor() as any)
				.setThumbnail(searchingThumbnail)
		],
		components: []
	});

	if (interaction.customId === "news_type") {
		const newsData: NewsData = await getNewsList(
			apiLocale,
			value
		);

		await interaction.editReply({
			components: [
				new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
					new StringSelectMenuBuilder()
						.setPlaceholder(tr("news_SelectPost"))
						.setCustomId("news_post")
						.setMinValues(1)
						.setMaxValues(1)
						.addOptions(
							newsData.data.list.map(data => {
								const date = new Date(data.post.created_at * 1000);
								return {
									label:
										data.post.subject.length < 100
											? data.post.subject
											: `${data.post.subject.slice(0, 97)}...`,
								description: formatNewsDate(date, locale),
									value: `${data.post.post_id}`
								};
							})
						)
				),
				new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
					new StringSelectMenuBuilder()
						.setPlaceholder(tr("news_SelectType"))
						.setCustomId("news_type")
						.setMinValues(1)
						.setMaxValues(1)
						.addOptions(
							{ label: tr("news_Notice"), emoji: "🔔", value: "1" },
							{ label: tr("news_Events"), emoji: "🔥", value: "2" },
							{ label: tr("news_Info"), emoji: "🗞️", value: "3" }
						)
				)
			]
		});
		return;
	}

	if (interaction.customId !== "news_post") return;

	const postData: PostData = await getPostFull(
		apiLocale,
		value
	);
	const { post, user, image_list, cover_list } = postData.post;
	const content = await parsePostContent(post.content, tr("news_Video"));
	const date = new Date(post.created_at * 1000);

	await interaction.editReply({
		embeds: [
			new EmbedBuilder()
				.setColor(getRandomColor() as any)
				.setAuthor({
					iconURL: user.avatar_url ?? "",
					name: user.nickname ?? "",
					url: `https://www.hoyolab.com/accountCenter?id=${user.uid}`
				})
				.setTitle(post.subject ?? tr("None"))
				.setURL(`https://www.hoyolab.com/article/${post.post_id || ""}`)
				.setDescription(
					content.length < 4096
						? content
						: `${content.slice(0, 4093)}...`
				)
				.setFooter({ text: formatNewsDate(date, locale) })
				.setImage(image_list[0]?.url ?? cover_list[0]?.url ?? null)
		]
	});
}

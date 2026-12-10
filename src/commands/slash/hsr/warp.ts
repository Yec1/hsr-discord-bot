import {
	ChatInputCommandInteraction,
	SlashCommandBuilder,
	EmbedBuilder,
	ActionRowBuilder,
	ButtonBuilder,
	TextInputBuilder,
	TextInputStyle,
	ModalBuilder,
	ButtonStyle,
	AttachmentBuilder,
	ComponentType,
	MessageFlags,
	StringSelectMenuBuilder,
	type MessageComponentInteraction
} from "discord.js";
import { executeSimulator, executeSimulatorSettings, simulatorCommand, simulatorSettingsCommand } from "@/utilities/hsr/simulator/discord.js";
import {
	getRandomColor,
	getResolvedUserLocale
} from "@/utilities/index.js";
import {
	resolveBotLocale,
	type BotLocale
} from "@/utilities/core/i18n.js";
import type { TranslationFunction } from "@/types/index.js";
import {
	OFFICIAL_WARP_COMMAND_COPY as OFFICIAL_COPY
} from "@/assets/languages/officialWarp.js";
import { database } from "@/index.js";
import { getLegacyAccounts } from "@/utilities/accountStore.js";
import {
	getOfficialWarpStore,
	OFFICIAL_WARP_LABELS,
	OFFICIAL_WARP_POOL_ORDER,
	syncOfficialWarpAccount,
	type OfficialWarpPool,
	type OfficialWarpStore
} from "@/utilities/hsr/officialWarp.js";
import {
	formatPoolVersion,
	getOfficialWarpBannerMenuPage,
	getOfficialWarpViewPool,
	renderOfficialWarpCard,
	type OfficialWarpLocale,
	type OfficialWarpView
} from "@/utilities/canvas/officialWarpCard.js";


const OFFICIAL_VIEW_ID = "official_warp_view";
const OFFICIAL_BANNER_ID = "official_warp_banner";
const OFFICIAL_BANNER_PREV = "official_warp_banner_prev";
const OFFICIAL_BANNER_NEXT = "official_warp_banner_next";
const OFFICIAL_PREV_ID = "official_warp_prev";
const OFFICIAL_NEXT_ID = "official_warp_next";
const OFFICIAL_STATE_TTL = 24 * 60 * 60 * 1000;

interface OfficialWarpMessageState {
	ownerId: string;
	uid: string;
	nickname: string | null;
	view: OfficialWarpView;
	page: number;
	bannerMenuPage: number;
	locale: OfficialWarpLocale;
	stale: boolean;
	expiresAt: number;
}

const officialWarpStateKey = (messageId: string) =>
	`officialWarpMessage:${messageId}`;

function officialWarpComponents(
	store: OfficialWarpStore,
	view: OfficialWarpView,
	page: number,
	pageCount: number,
	locale: OfficialWarpLocale,
	requestedBannerMenuPage: number
) {
	const copy = OFFICIAL_COPY[locale];
	const selectedPool = getOfficialWarpViewPool(view);
	const select = new StringSelectMenuBuilder()
		.setCustomId(OFFICIAL_VIEW_ID)
		.setPlaceholder(copy.selectType)
		.addOptions(
			{
				label: copy.overview,
				value: "overview",
				default: view === "overview"
			},
			...OFFICIAL_WARP_POOL_ORDER.map(pool => ({
				label: OFFICIAL_WARP_LABELS[locale][pool],
				value: pool,
				default: selectedPool === pool
			}))
		);
	const rows: Array<
		| ActionRowBuilder<ButtonBuilder>
		| ActionRowBuilder<StringSelectMenuBuilder>
	> = [
		new ActionRowBuilder<ButtonBuilder>().addComponents(
			new ButtonBuilder()
				.setCustomId(OFFICIAL_PREV_ID)
				.setLabel(copy.previous)
				.setStyle(ButtonStyle.Secondary)
				.setDisabled(page <= 1),
			new ButtonBuilder()
				.setCustomId("official_warp_page")
				.setLabel(`${page} / ${pageCount}`)
				.setStyle(ButtonStyle.Secondary)
				.setDisabled(true),
			new ButtonBuilder()
				.setCustomId(OFFICIAL_NEXT_ID)
				.setLabel(copy.next)
				.setStyle(ButtonStyle.Secondary)
				.setDisabled(page >= pageCount)
		),
		new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select)
	];
	let bannerMenuPage = 1;
	if (selectedPool) {
		const menu = getOfficialWarpBannerMenuPage(
			store,
			selectedPool,
			requestedBannerMenuPage
		);
		bannerMenuPage = menu.page;
		if (menu.cards.length) {
			const options = [
				...(menu.hasPrevious
					? [
							{
								label: copy.previousBanners,
								value: OFFICIAL_BANNER_PREV
							}
						]
					: []),
				...menu.cards.map(card => ({
					label: `${formatPoolVersion(card.version)} · ${card.poolName}`.slice(
						0,
						100
					),
					value: `banner:${card.pool}:${card.gachaId}`,
					default: view === `banner:${card.pool}:${card.gachaId}`
				})),
				...(menu.hasNext
					? [
							{
								label: copy.nextBanners,
								value: OFFICIAL_BANNER_NEXT
							}
						]
					: [])
			];
			rows.push(
				new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
					new StringSelectMenuBuilder()
						.setCustomId(OFFICIAL_BANNER_ID)
						.setPlaceholder(
							`${copy.selectBanner} · ${menu.page}/${menu.pageCount}`
						)
						.addOptions(options)
				)
			);
		}
	}
	return { rows, bannerMenuPage };
}

async function officialWarpPayload(options: {
	store: OfficialWarpStore;
	uid: string;
	nickname: string | null;
	view: OfficialWarpView;
	page: number;
	bannerMenuPage: number;
	locale: OfficialWarpLocale;
	stale?: boolean;
}) {
	const rendered = await renderOfficialWarpCard(options);
	const components = officialWarpComponents(
		options.store,
		options.view,
		rendered.page,
		rendered.pageCount,
		options.locale,
		options.bannerMenuPage
	);
	return {
		rendered,
		bannerMenuPage: components.bannerMenuPage,
		payload: {
			content: null,
			embeds: [],
			attachments: [],
			files: [
				new AttachmentBuilder(rendered.buffer, {
					name: "official-warp.webp"
				})
			],
			components: components.rows
		}
	};
}

async function handleOfficialWarpComponent(
	component: MessageComponentInteraction
): Promise<void> {
	const fallbackLocale = await getResolvedUserLocale(
		component.user.id,
		component.locale
	);
	const key = officialWarpStateKey(component.message.id);
	const state = (await database.get(key)) as OfficialWarpMessageState | null;
	const locale = state?.locale ?? fallbackLocale;
	if (!state || state.expiresAt <= Date.now()) {
		if (state) await database.delete(key);
		await component.reply({
			content: OFFICIAL_COPY[locale].expired,
			flags: MessageFlags.Ephemeral
		});
		return;
	}
	if (component.user.id !== state.ownerId) {
		await component.reply({
			content: OFFICIAL_COPY[locale].notOwner,
			flags: MessageFlags.Ephemeral
		});
		return;
	}

	await component.deferUpdate();
	try {
		const selected = component.isStringSelectMenu()
			? component.values[0]
			: component.customId;
		if (
			component.isStringSelectMenu() &&
			component.customId === OFFICIAL_VIEW_ID
		) {
			state.view = selected as OfficialWarpView;
			state.page = 1;
			state.bannerMenuPage = 1;
		} else if (
			component.isStringSelectMenu() &&
			component.customId === OFFICIAL_BANNER_ID
		) {
			if (selected === OFFICIAL_BANNER_PREV) state.bannerMenuPage--;
			else if (selected === OFFICIAL_BANNER_NEXT) state.bannerMenuPage++;
			else {
				state.view = selected as OfficialWarpView;
				state.page = 1;
			}
		} else if (component.customId === OFFICIAL_PREV_ID) {
			state.page--;
		} else if (component.customId === OFFICIAL_NEXT_ID) {
			state.page++;
		}

		const store = await getOfficialWarpStore(state.ownerId, state.uid);
		if (!store) throw new Error("Official warp store is unavailable");
		const next = await officialWarpPayload({
			store,
			uid: state.uid,
			nickname: state.nickname,
			view: state.view,
			page: state.page,
			bannerMenuPage: state.bannerMenuPage,
			locale: state.locale,
			stale: state.stale
		});
		state.page = next.rendered.page;
		state.bannerMenuPage = next.bannerMenuPage;
		state.expiresAt = Date.now() + OFFICIAL_STATE_TTL;
		await component.editReply(next.payload as any);
		await database.set(key, state);
	} catch (error: any) {
		console.error(`Official warp render failed: ${error?.message || error}`);
		await component.editReply({
			content: OFFICIAL_COPY[locale].renderFailed,
			components: []
		});
	}
}

async function runOfficialWarpCommand(
	interaction: ChatInputCommandInteraction,
	tr: TranslationFunction,
	locale: BotLocale
): Promise<void> {
	const accounts = await getLegacyAccounts(database, interaction.user.id);
	const rawIndex = interaction.options.getString("account");
	const accountIndex = rawIndex === null ? 0 : Number(rawIndex);
	const account =
		Number.isInteger(accountIndex) && accountIndex >= 0
			? accounts[accountIndex]
			: undefined;
	if (!account) {
		await interaction.reply({
			content: tr("account_NoAccount"),
			flags: MessageFlags.Ephemeral
		});
		return;
	}

	// Start the HoYoLAB sync while Discord acknowledges the command.
	const syncing = syncOfficialWarpAccount(
		interaction.user.id,
		account,
		"command"
	);
	syncing.catch(() => {});
	await interaction.deferReply();
	let store: OfficialWarpStore | null = null;
	let stale = false;
	try {
		store = await syncing;
	} catch (error: any) {
		console.error(`Official warp sync failed: ${error?.message || error}`);
		store = await getOfficialWarpStore(interaction.user.id, account.uid);
		stale = true;
	}
	if (!store) {
		await interaction.editReply({
			embeds: [
				new EmbedBuilder()
					.setColor("#E76161")
					.setTitle(tr("warp_Error"))
					.setDescription(OFFICIAL_COPY[locale].fetchFailed)
			]
		});
		return;
	}

	const view: OfficialWarpView = "overview";
	const page = 1;
	const bannerMenuPage = 1;
	const initial = await officialWarpPayload({
		store,
		uid: account.uid,
		nickname: account.nickname,
		view,
		page,
		bannerMenuPage,
		locale,
		stale
	});
	const message = await interaction.editReply(initial.payload as any);
	await database.set(officialWarpStateKey(message.id), {
		ownerId: interaction.user.id,
		uid: account.uid,
		nickname: account.nickname,
		view,
		page: initial.rendered.page,
		bannerMenuPage: initial.bannerMenuPage,
		locale,
		stale,
		expiresAt: Date.now() + OFFICIAL_STATE_TTL
	} satisfies OfficialWarpMessageState);
}

export default {
	data: new SlashCommandBuilder()
		.setName("warp")
		.setDescription("...")
		.setNameLocalizations({
			"zh-TW": "躍遷"
		})
		.setDescriptionLocalizations({
			"zh-TW": "..."
		})
		.addSubcommand(simulatorCommand())
		.addSubcommand(simulatorSettingsCommand())
		.addSubcommand(subcommand =>
			subcommand
				.setName("log")
				.setDescription("View official HoYoLAB warp records")
				.setNameLocalizations({
					"zh-TW": "紀錄"
				})
				.setDescriptionLocalizations({
					"zh-TW": "查看 HoYoLAB 官方躍遷紀錄"
				})
				.addStringOption(option =>
					option
						.setName("import")
						.setDescription("Use the legacy URL import")
						.setNameLocalizations({
							"zh-TW": "匯入"
						})
						.setDescriptionLocalizations({
							"zh-TW": "使用舊版網址匯入"
						})
						.setRequired(false)
						.addChoices(
							{
								name: "How to get url",
								name_localizations: {
									"zh-TW": "如何取得躍遷紀錄連結"
								},
								value: "how"
							},
							{
								name: "Query warp records",
								name_localizations: {
									"zh-TW": "查詢躍遷紀錄"
								},
								value: "query"
							}
						)
				)
				.addStringOption(option =>
					option
						.setName("account")
						.setDescription(
							"HSR account; defaults to the first account"
						)
						.setNameLocalizations({
							"zh-TW": "帳號"
						})
						.setDescriptionLocalizations({
							"zh-TW": "HSR 帳號，未選擇時使用第一個帳號"
						})
						.setRequired(false)
						.setAutocomplete(true)
				)
		),
	handleOfficialWarpComponent,
	/**
	 *
	 * @param {ChatInputCommandInteraction} interaction
	 * @param {TranslationFunction} tr
	 */
	async execute(
		interaction: ChatInputCommandInteraction,
		tr: TranslationFunction,
		preferredLocale?: BotLocale
	): Promise<void> {
		const locale = resolveBotLocale(preferredLocale, interaction.locale);
		const cmd = interaction.options.getSubcommand();

		if (cmd === "simulator") return executeSimulator(interaction, locale);
		if (cmd === "simulator-setting") return executeSimulatorSettings(interaction, locale);

		if (cmd == "log") {
			const type = interaction.options.getString("import");
			if (type == "how") {
				await interaction.reply({
					embeds: [
						new EmbedBuilder()
							.setColor(getRandomColor() as any)
							.setImage(
								"https://media.discordapp.net/attachments/1057244827688910850/1120365039803707412/warp.gif"
							)
							.setTitle(tr("warp_HowToGet"))
							.setDescription(
								tr("warp_HowToGetDesc", {
									z: `\`\`\`powershell\n[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12; Invoke-Expression (New-Object Net.WebClient).DownloadString("https://gist.githubusercontent.com/Star-Rail-Station/2512df54c4f35d399cc9abbde665e8f0/raw/get_warp_link_os.ps1")\n\`\`\``
								})
							)
					]
				});
				return;
			}

			if (type == "query") {
				await interaction.showModal(
					new ModalBuilder()
						.setCustomId("warp_query")
						.setTitle(tr("warp_Title"))
						.addComponents(
							new ActionRowBuilder().addComponents(
								new TextInputBuilder()
									.setCustomId("warpUrl")
									.setLabel(tr("warp_Input"))
									.setPlaceholder("URL")
									.setStyle(TextInputStyle.Paragraph)
									.setRequired(true)
									.setMinLength(50)
									.setMaxLength(4000)
							) as any
						)
				);
				return;
			}

			await runOfficialWarpCommand(interaction, tr, locale);
		}
	}
};

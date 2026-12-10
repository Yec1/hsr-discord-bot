import {
	ActionRowBuilder,
	AttachmentBuilder,
	ButtonBuilder,
	ButtonStyle,
	EmbedBuilder,
	MessageFlags,
	ModalBuilder,
	SlashCommandSubcommandBuilder,
	StringSelectMenuBuilder,
	TextInputBuilder,
	TextInputStyle,
	type AutocompleteInteraction,
	type ButtonInteraction,
	type ChatInputCommandInteraction,
	type Interaction,
	type StringSelectMenuInteraction
} from "discord.js";
import { COPY, poolKinds, simLocale } from "./copy.js";
import {
	availableBanners,
	bannerLabel,
	nonUpChoices,
	STANDARD_CHARACTERS,
	versionNumber
} from "./catalog.js";
import { defaultRules, emptyPool } from "./engine.js";
import { getCatalog } from "./update.js";
import { simulatorStore } from "./store.js";
import { renderSimulatorCard } from "../../canvas/simulatorCard.js";
import type {
	PoolKind,
	SimBanner,
	SimCatalog,
	SimLocale,
	SimMode,
	SimResult
} from "./types.js";

type DrawInteraction =
	| ChatInputCommandInteraction
	| ButtonInteraction
	| StringSelectMenuInteraction;
interface Prompt {
	owner: string;
	locale: SimLocale;
	mode: SimMode;
	banner: string;
	count: 1 | 10;
	animation: boolean;
	expires: number;
}
const renderJobs = new Map<string, Promise<Buffer>>();
let drawing = 0;
const animations: Record<number, string> = {
	3: "https://cdn.discordapp.com/attachments/1057244827688910850/1121719455211323432/event-three.gif",
	4: "https://cdn.discordapp.com/attachments/1057244827688910850/1121124317028163614/event-four_1.gif",
	5: "https://media.discordapp.net/attachments/1057244827688910850/1121124667642630244/event-five_1.gif"
};
export function simulatorCommand(): SlashCommandSubcommandBuilder {
	return new SlashCommandSubcommandBuilder()
		.setName("simulator")
		.setNameLocalizations({ "zh-TW": "模擬", "zh-CN": "模拟" })
		.setDescription("Simulate a warp with independent pity and collection")
		.addStringOption(o =>
			o
				.setName("time")
				.setDescription("Number of warps")
				.setNameLocalizations({ "zh-TW": "次數" })
				.setRequired(true)
				.addChoices(
					{ name: "Single / 單抽", value: "one" },
					{ name: "Ten / 十抽", value: "ten" }
				)
		)
		.addStringOption(o =>
			o
				.setName("banner")
				.setDescription(
					"Search version, character or light cone; defaults to current"
				)
				.setNameLocalizations({ "zh-TW": "卡池" })
				.setAutocomplete(true)
		)
		.addStringOption(o =>
			o
				.setName("mode")
				.setDescription("Standard or custom rules")
				.setNameLocalizations({ "zh-TW": "模式" })
				.addChoices(
					{ name: "Standard / 標準", value: "standard" },
					{ name: "Custom / 自訂", value: "custom" }
				)
		)
		.addBooleanOption(o =>
			o
				.setName("animation")
				.setDescription("Play warp animation (default on)")
				.setNameLocalizations({ "zh-TW": "動畫" })
		);
}
export function simulatorSettingsCommand(): SlashCommandSubcommandBuilder {
	return new SlashCommandSubcommandBuilder()
		.setName("simulator-setting")
		.setNameLocalizations({ "zh-TW": "模擬設定", "zh-CN": "模拟设置" })
		.setDescription("Custom rates, non-UP selection and standard reward")
		.addStringOption(o =>
			o
				.setName("action")
				.setDescription("Settings action")
				.addChoices(
					{ name: "Custom rates / 自訂機率", value: "rates" },
					{ name: "Non-UP roster / 星緣相邀", value: "nonup" },
					{ name: "300-warp reward / 300 抽自選", value: "reward" }
				)
		)
		.addStringOption(o =>
			o
				.setName("type")
				.setDescription("Pool category")
				.addChoices(
					...poolKinds.map(kind => ({
						name: `${COPY.tw.pools[kind]} / ${COPY.en.pools[kind]}`,
						value: kind
					}))
				)
		)
		.addStringOption(o =>
			o
				.setName("mode")
				.setDescription("Mode for roster or reward")
				.addChoices(
					{ name: "Standard / 標準", value: "standard" },
					{ name: "Custom / 自訂", value: "custom" }
				)
		)
		.addBooleanOption(o =>
			o
				.setName("guarantee")
				.setDescription("Custom mode: next five-star guaranteed UP")
		);
}
export async function simulatorAutocomplete(
	interaction: AutocompleteInteraction,
	locale: SimLocale
): Promise<void> {
	try {
		const catalog = getCatalog(),
			query = String(interaction.options.getFocused())
				.trim()
				.toLocaleLowerCase();
		const banners = availableBanners(catalog).filter(b => {
			const itemNames = b.up5.flatMap(id =>
				Object.values(catalog.items[id]!.names)
			);
			return [b.version, COPY[locale].pools[b.kind], ...itemNames]
				.join(" ")
				.toLocaleLowerCase()
				.includes(query);
		});
		// Surface the newest ready previews before current collaboration reruns.
		// Keep availableBanners' active-first order for the default draw selection.
		banners.sort(
			(a, b) => versionNumber(b.version) - versionNumber(a.version)
		);
		await interaction.respond(
			banners.slice(0, 25).map(b => ({
				name: `${bannerLabel(b, catalog, locale)} · ${COPY[locale].pools[b.kind]}`.slice(
					0,
					100
				),
				value: b.id
			}))
		);
	} catch (error) {
		console.error("[Simulator] Autocomplete", error);
		await interaction.respond([]);
	}
}
function resultComponents(
	result: SimResult,
	owner: string,
	locale: SimLocale
): ActionRowBuilder<ButtonBuilder>[] {
	// A skipped animation can finish after its result has already been continued.
	if (simulatorStore().getResult(result.requestId, owner)?.continuationId)
		return [];
	const copy = COPY[locale];
	return [
		new ActionRowBuilder<ButtonBuilder>().addComponents(
			new ButtonBuilder()
				.setCustomId(
					`sim2:again:1:${owner}:${result.requestId}:${locale}`
				)
				.setLabel(copy.single)
				.setStyle(ButtonStyle.Secondary)
				.setDisabled(result.banner.kind === "beginner"),
			new ButtonBuilder()
				.setCustomId(
					`sim2:again:10:${owner}:${result.requestId}:${locale}`
				)
				.setLabel(copy.again)
				.setStyle(ButtonStyle.Primary)
				.setDisabled(
					result.banner.kind === "beginner" &&
						result.state.total >= 50
				),
			new ButtonBuilder()
				.setCustomId(
					`sim2:pity:0:${owner}:${result.requestId}:${locale}`
				)
				.setLabel(
					`${result.state.pity5}/${result.hardPity ?? defaultRules(result.banner.kind).hard5}`
				)
				.setStyle(ButtonStyle.Secondary)
				.setDisabled(true)
		)
	];
}
async function imageFor(result: SimResult, locale: SimLocale): Promise<Buffer> {
	const key = `${result.requestId}:${locale}`;
	if (renderJobs.has(key)) return renderJobs.get(key)!;
	if (drawing >= 3) throw new Error("Drawing queue busy");
	drawing++;
	const promise = renderSimulatorCard(result, locale).finally(() => {
		renderJobs.delete(key);
		drawing--;
	});
	renderJobs.set(key, promise);
	return promise;
}
async function showResult(
	interaction: DrawInteraction,
	result: SimResult,
	locale: SimLocale,
	rendered: Buffer | null = null
): Promise<void> {
	const copy = COPY[locale];
	const catalog = getCatalog();
	const targets = result.target ? [result.target] : result.banner.up5;
	const summary = [
		result.banner.version,
		copy.pools[result.banner.kind],
		targets.map(id => catalog.items[id]?.names[locale] ?? id).join(" / ")
	]
		.filter(Boolean)
		.join(" ");
	try {
		const buffer = rendered ?? (await imageFor(result, locale));
		await interaction.editReply({
			content: summary,
			embeds: [],
			attachments: [],
			files: [
				new AttachmentBuilder(buffer, { name: "warp-result.webp" })
			],
			components: resultComponents(result, interaction.user.id, locale)
		});
	} catch (error) {
		console.error("[Simulator] Result rendering/delivery", error);
		await interaction
			.editReply({
				content: `${summary}\n${copy.fallback}\n${result.pulls.map((p, i) => `${i + 1}. ${"★".repeat(p.item.rarity)} ${p.item.names[locale]}${p.new ? " · NEW" : ""}`).join("\n")}`,
				embeds: [],
				attachments: [],
				components: resultComponents(
					result,
					interaction.user.id,
					locale
				)
			})
			.catch(() => {});
	}
}
async function draw(
	interaction: DrawInteraction,
	catalog: SimCatalog,
	banner: SimBanner,
	mode: SimMode,
	count: 1 | 10,
	locale: SimLocale,
	animation: boolean,
	target?: string,
	requestId = interaction.id
): Promise<void> {
	const copy = COPY[locale],
		store = simulatorStore();
	let rendered: Buffer | null = null;
	try {
		if (!interaction.deferred && !interaction.replied)
			await interaction.deferReply();
		const first = !store.hasUser(interaction.user.id);
		const result = store.pull(
			interaction.user.id,
			requestId,
			catalog,
			banner,
			mode,
			count,
			target
		);
		if (first)
			await interaction
				.followUp({
					content: copy.reset,
					flags: MessageFlags.Ephemeral
				})
				.catch(() => {});
		if (animation) {
			await interaction.editReply({
				content: null,
				embeds: [
					new EmbedBuilder().setImage(
						animations[
							Math.max(...result.pulls.map(p => p.item.rarity))
						]!
					)
				],
				components: [
					new ActionRowBuilder<ButtonBuilder>().addComponents(
						new ButtonBuilder()
							.setCustomId(
								`sim2:replay:0:${interaction.user.id}:${result.requestId}:${locale}`
							)
							.setLabel(copy.skip)
							.setStyle(ButtonStyle.Secondary)
					)
				]
			});
			// Independent timer and persistent replay control survive collector expiry.
			// Pre-render while the animation is showing.
			// The finished job leaves renderJobs, so keep its buffer for the result.
			const rendering = imageFor(result, locale).catch(() => null);
			[rendered] = await Promise.all([
				rendering,
				new Promise(resolve => setTimeout(resolve, 6500))
			]);
		}
		await showResult(interaction, result, locale, rendered);
	} catch (error) {
		console.error("[Simulator] Draw failed", error);
		const saved = store.getResult(requestId, interaction.user.id);
		if (saved && interaction.deferred) {
			await showResult(interaction, saved, locale);
			return;
		}
		const message =
			banner.kind === "beginner" ? copy.beginnerLimit : copy.error;
		if (interaction.deferred || interaction.replied)
			await interaction
				.editReply({ content: message, embeds: [], components: [] })
				.catch(() => {});
		else
			await interaction
				.reply({ content: message, flags: MessageFlags.Ephemeral })
				.catch(() => {});
	}
}
export async function executeSimulator(
	interaction: ChatInputCommandInteraction,
	locale: SimLocale
): Promise<void> {
	const catalog = getCatalog(),
		copy = COPY[locale],
		store = simulatorStore();
	const chosen = interaction.options.getString("banner");
	const banners = availableBanners(catalog);
	const banner = chosen
		? banners.find(b => b.id === chosen)
		: banners.find(
				b =>
					b.kind === "character" &&
					b.start !== null &&
					b.start <= Date.now() &&
					(b.end === null || b.end > Date.now())
			);
	if (!banner) {
		await interaction.reply({
			content: copy.noPool,
			flags: MessageFlags.Ephemeral
		});
		return;
	}
	const mode =
			interaction.options.getString("mode") === "custom"
				? "custom"
				: "standard",
		count = interaction.options.getString("time") === "one" ? 1 : 10;
	if (banner.selectable) {
		store.setMeta(`prompt:${interaction.id}`, {
			owner: interaction.user.id,
			locale,
			mode,
			banner: banner.id,
			count,
			animation: interaction.options.getBoolean("animation") ?? true,
			expires: Date.now() + 10 * 60_000
		} satisfies Prompt);
		await interaction.reply({
			content: copy.choose,
			flags: MessageFlags.Ephemeral,
			components: [
				new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
					new StringSelectMenuBuilder()
						.setCustomId(
							`sim2:target:0:${interaction.user.id}:${interaction.id}:${locale}`
						)
						.setPlaceholder(copy.choose)
						.addOptions(
							banner.up5.map(id => ({
								label: catalog.items[id]!.names[locale],
								value: id
							}))
						)
				)
			]
		});
		return;
	}
	await draw(
		interaction,
		catalog,
		banner,
		mode,
		count,
		locale,
		interaction.options.getBoolean("animation") ?? true
	);
}
export async function executeSimulatorSettings(
	interaction: ChatInputCommandInteraction,
	locale: SimLocale
): Promise<void> {
	const store = simulatorStore(),
		copy = COPY[locale],
		catalog = getCatalog();
	const kind = (interaction.options.getString("type") ??
		"character") as PoolKind;
	const mode: SimMode =
		interaction.options.getString("mode") === "custom"
			? "custom"
			: "standard";
	const action = interaction.options.getString("action") ?? "rates";
	const user = store.getUser(interaction.user.id);
	if (action === "rates") {
		const rules = user.custom.settings[kind] ?? defaultRules(kind),
			state = user.custom.pools[kind] ?? emptyPool();
		const guarantee =
			interaction.options.getBoolean("guarantee") ?? state.guarantee5;
		const values = [
			state.pity5,
			rules.soft5,
			rules.hard5,
			rules.base5,
			rules.up5
		];
		await interaction.showModal(
			new ModalBuilder()
				.setCustomId(
					`sim2:settings:${kind}:${guarantee ? 1 : 0}:${locale}`
				)
				.setTitle(copy.custom)
				.addComponents(
					...values.map((value, i) =>
						new ActionRowBuilder<TextInputBuilder>().addComponents(
							new TextInputBuilder()
								.setCustomId(`value${i}`)
								.setLabel(copy.rateLabels[i]!)
								.setValue(String(value))
								.setStyle(TextInputStyle.Short)
								.setRequired(true)
								.setMaxLength(10)
						)
					)
				)
		);
		return;
	}
	const latest = availableBanners(catalog)
		.filter(b => b.kind === "character")
		.sort(
			(a, b) => versionNumber(b.version) - versionNumber(a.version)
		)[0]!;
	const ids =
		action === "nonup" ? nonUpChoices(latest.version) : STANDARD_CHARACTERS;
	if (
		action === "reward" &&
		((user[mode].pools.standard?.total ?? 0) < 300 ||
			user[mode].standardRewardClaimed)
	) {
		await interaction.reply({
			content: copy.unavailableReward,
			flags: MessageFlags.Ephemeral
		});
		return;
	}
	await interaction.reply({
		content: action === "nonup" ? copy.nonUp : copy.reward,
		flags: MessageFlags.Ephemeral,
		components: [
			new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
				new StringSelectMenuBuilder()
					.setCustomId(
						`sim2:${action}:${mode}:${interaction.user.id}:0:${locale}`
					)
					.setMinValues(action === "nonup" ? 7 : 1)
					.setMaxValues(action === "nonup" ? 7 : 1)
					.addOptions(
						ids.map(id => ({
							label: catalog.items[id]!.names[locale],
							value: id
						}))
					)
			)
		]
	});
}
export async function handleSimulatorInteraction(
	interaction: Interaction
): Promise<boolean> {
	if (
		!("customId" in interaction) ||
		!interaction.customId.startsWith("sim2:")
	)
		return false;
	if (
		!interaction.isButton() &&
		!interaction.isStringSelectMenu() &&
		!interaction.isModalSubmit()
	)
		return false;
	const parts = interaction.customId.split(":"),
		action = parts[1];
	if (interaction.isModalSubmit()) {
		const kind = parts[2] as PoolKind,
			locale = simLocale(parts[4]),
			copy = COPY[locale];
		try {
			if (action !== "settings" || !poolKinds.includes(kind))
				throw new Error("Invalid settings");
			const values = Array.from({ length: 5 }, (_, i) => {
				const raw = interaction.fields
					.getTextInputValue(`value${i}`)
					.trim();
				return raw === "" ? NaN : Number(raw);
			});
			const [pity, soft5, hard5, base5, up5] = values as [
				number,
				number,
				number,
				number,
				number
			];
			simulatorStore().settings(
				interaction.user.id,
				kind,
				{ ...defaultRules(kind), soft5, hard5, base5, up5 },
				pity,
				parts[3] === "1"
			);
			await interaction.reply({
				content: copy.saved,
				flags: MessageFlags.Ephemeral
			});
		} catch {
			await interaction.reply({
				content: copy.invalid,
				flags: MessageFlags.Ephemeral
			});
		}
		return true;
	}
	const locale = simLocale(parts[5]),
		copy = COPY[locale],
		owner = parts[3],
		resultId = parts[4]!,
		store = simulatorStore();
	if (owner !== interaction.user.id) {
		await interaction.reply({
			content: copy.notOwner,
			flags: MessageFlags.Ephemeral
		});
		return true;
	}
	try {
		if (action === "target" && interaction.isStringSelectMenu()) {
			const prompt = store.getMeta<Prompt>(`prompt:${resultId}`),
				catalog = getCatalog();
			const banner = catalog.banners.find(b => b.id === prompt?.banner);
			if (
				!prompt ||
				prompt.owner !== owner ||
				prompt.expires < Date.now() ||
				!banner ||
				!banner.up5.includes(interaction.values[0]!)
			)
				throw new Error("Expired selection");
			await draw(
				interaction,
				catalog,
				banner,
				prompt.mode,
				prompt.count,
				locale,
				prompt.animation,
				interaction.values[0],
				resultId
			);
			await interaction.message.edit({ components: [] }).catch(() => {});
		} else if (
			(action === "nonup" || action === "reward") &&
			interaction.isStringSelectMenu()
		) {
			const mode: SimMode = parts[2] === "custom" ? "custom" : "standard",
				catalog = getCatalog();
			const latest = availableBanners(catalog)
				.filter(b => b.kind === "character")
				.sort(
					(a, b) =>
						versionNumber(b.version) - versionNumber(a.version)
				)[0]!;
			if (action === "nonup")
				store.setNonUp(
					owner,
					mode,
					interaction.values,
					nonUpChoices(latest.version)
				);
			else
				store.claimStandard(
					owner,
					mode,
					interaction.values[0]!,
					STANDARD_CHARACTERS
				);
			await interaction.update({
				content:
					action === "nonup"
						? copy.nonUpSaved
						: `${copy.reward}: ${catalog.items[interaction.values[0]!]!.names[locale]}`,
				components: []
			});
		} else if (interaction.isButton()) {
			const previous = store.getResult(resultId, owner);
			if (!previous) throw new Error("Missing result");
			if (action === "replay") {
				await interaction.deferUpdate();
				await showResult(interaction, previous, locale);
			} else if (action === "again") {
				const catalog = getCatalog(),
					result = store.continuePull(
						owner,
						resultId,
						interaction.id,
						catalog,
						parts[2] === "1" ? 1 : 10
					);
				if (!result) {
					await interaction.deferUpdate();
					return true;
				}
				await interaction.deferReply();
				await interaction.message
					.edit({ components: [] })
					.catch(error => {
						console.error(
							"[Simulator] Removing repeat controls",
							error
						);
					});
				await draw(
					interaction,
					catalog,
					result.banner,
					result.mode,
					parts[2] === "1" ? 1 : 10,
					locale,
					true,
					result.target
				);
			}
		}
	} catch (error) {
		console.error("[Simulator] Interaction", error);
		if (!interaction.replied && !interaction.deferred)
			await interaction.reply({
				content: copy.error,
				flags: MessageFlags.Ephemeral
			});
	}
	return true;
}

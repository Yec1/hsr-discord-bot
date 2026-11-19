import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	ChatInputCommandInteraction,
	EmbedBuilder,
	FileUploadBuilder,
	LabelBuilder,
	MessageFlags,
	ModalBuilder,
	SlashCommandBuilder,
	StringSelectMenuBuilder,
	TextInputBuilder,
	TextInputStyle,
	User
} from "discord.js";
import type { TranslationFunction } from "@/types/index.js";
import { createTranslator } from "@/utilities/core/i18n.js";
import { getResolvedUserLocale } from "@/utilities/index.js";

const DEFAULT_DEVELOPER_IDS = ["283946584461410305", "878830839822176287"];
const CONTACT_PREFIX = "contact-dev";
const IMAGE_UPLOAD_ID = "attachments";
const MAX_IMAGE_ATTACHMENTS = 4;
const messageCooldowns = new Map<string, number>();
const categoryKeys: Record<string, string> = {
	bug: "contact_CategoryBug",
	suggestion: "contact_CategorySuggestion",
	question: "contact_CategoryQuestion",
	other: "contact_CategoryOther"
};

function getDeveloperIds(): string[] {
	const configured = [
		process.env.CONTACT_DEV_IDS,
		process.env.DEVIDS,
		process.env.DEVELOPER_ID
	]
		.filter(Boolean)
		.join(",");
	const ids = configured
		.split(/[\s,]+/)
		.map(id => id.trim())
		.filter(id => /^\d{15,25}$/.test(id));
	return [...new Set(ids.length ? ids : DEFAULT_DEVELOPER_IDS)];
}

function isDeveloper(userId: string): boolean {
	return getDeveloperIds().includes(userId);
}

function replyButtonRow(userId: string, tr: TranslationFunction) {
	return new ActionRowBuilder<ButtonBuilder>().addComponents(
		new ButtonBuilder()
			.setCustomId(`${CONTACT_PREFIX}:reply:${userId}`)
			.setLabel(tr("contact_ReplyUser"))
			.setStyle(ButtonStyle.Primary),
		new ButtonBuilder()
			.setCustomId(`${CONTACT_PREFIX}:close:${userId}`)
			.setLabel(tr("contact_Close"))
			.setStyle(ButtonStyle.Secondary)
	);
}

function continueButton(userId: string, tr: TranslationFunction) {
	return new ActionRowBuilder<ButtonBuilder>().addComponents(
		new ButtonBuilder()
			.setCustomId(`${CONTACT_PREFIX}:continue:${userId}`)
			.setLabel(tr("contact_Continue"))
			.setStyle(ButtonStyle.Primary)
	);
}

function imageUpload() {
	return new FileUploadBuilder({
		custom_id: IMAGE_UPLOAD_ID,
		min_values: 0,
		max_values: MAX_IMAGE_ATTACHMENTS,
		required: false,
		file_types: ["image"]
	} as any);
}

function uploadedImages(interaction: any): any[] {
	const attachments = interaction.fields.getUploadedFiles(IMAGE_UPLOAD_ID, false);
	return attachments ? [...attachments.values()] : [];
}

function isImageAttachment(attachment: any): boolean {
	const contentType = String(attachment.contentType || "").toLowerCase();
	const filename = String(attachment.name || "").toLowerCase();
	return contentType.startsWith("image/") || /\.(?:png|jpe?g|gif|webp|bmp|avif)$/i.test(filename);
}

async function downloadImages(interaction: any) {
	const attachments = uploadedImages(interaction);
	if (attachments.some(attachment => !isImageAttachment(attachment))) throw new Error("Only image attachments are supported");
	return Promise.all(attachments.map(async (attachment, index) => {
		const response = await fetch(attachment.url);
		if (!response.ok) throw new Error(`Failed to download attachment ${attachment.id}`);
		const fallbackName = `image-${index + 1}.png`;
		const name = String(attachment.name || fallbackName).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100) || fallbackName;
		return { attachment: Buffer.from(await response.arrayBuffer()), name };
	}));
}

async function replyEphemeral(interaction: any, content: string) {
	if (interaction.deferred || interaction.replied) return interaction.editReply({ content });
	return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

function contactModal(tr: TranslationFunction) {
	const category = new StringSelectMenuBuilder()
		.setCustomId("category")
		.setPlaceholder(tr("contact_CategoryPlaceholder"))
		.setMinValues(1)
		.setMaxValues(1)
		.addOptions(
			{ label: tr("contact_CategoryBug"), value: "bug", description: tr("contact_CategoryBugDesc") },
			{ label: tr("contact_CategorySuggestion"), value: "suggestion", description: tr("contact_CategorySuggestionDesc") },
			{ label: tr("contact_CategoryQuestion"), value: "question", description: tr("contact_CategoryQuestionDesc") },
			{ label: tr("contact_CategoryOther"), value: "other", description: tr("contact_CategoryOtherDesc") }
		);
	const message = new TextInputBuilder()
		.setCustomId("message")
		.setStyle(TextInputStyle.Paragraph)
		.setMinLength(1)
		.setMaxLength(1800)
		.setRequired(true)
		.setPlaceholder(tr("contact_MessagePlaceholder"));

	return new ModalBuilder()
		.setCustomId(`${CONTACT_PREFIX}:form`)
		.setTitle(tr("contact_Title"))
		.setLabelComponents(
			new LabelBuilder()
				.setLabel(tr("contact_IssueType"))
				.setDescription(tr("contact_CategoryDesc"))
				.setStringSelectMenuComponent(category),
			new LabelBuilder()
				.setLabel(tr("contact_Message"))
				.setDescription(tr("contact_MessageDesc"))
				.setTextInputComponent(message),
			new LabelBuilder()
				.setLabel(tr("contact_Attachments"))
				.setDescription(tr("contact_AttachmentsDesc"))
				.setFileUploadComponent(imageUpload())
		);
}

export async function showContactDevModal(
	interaction: ChatInputCommandInteraction,
	providedTr?: TranslationFunction
): Promise<void> {
	const tr = providedTr ?? createTranslator(
		await getResolvedUserLocale(interaction.user.id, interaction.locale)
	);
	await interaction.showModal(contactModal(tr));
}

async function fetchDeveloperUsers(interaction: any): Promise<User[]> {
	const users: User[] = [];
	for (const id of getDeveloperIds()) {
		try {
			users.push(await interaction.client.users.fetch(id));
		} catch (error) {
			console.error(`Failed to fetch developer ${id}:`, error);
		}
	}
	return users;
}

export async function sendContactDevMessage(interaction: any): Promise<void> {
	const tr = createTranslator(
		await getResolvedUserLocale(interaction.user.id, interaction.locale)
	);
	await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
	const message = interaction.fields.getTextInputValue("message").trim();
	const category = interaction.fields.getStringSelectValues("category")[0] || "other";
	if (!message) {
		await replyEphemeral(interaction, tr("contact_MessageRequired"));
		return;
	}
	let files;
	try {
		files = await downloadImages(interaction);
	} catch {
		await replyEphemeral(interaction, tr("contact_ImagesOnly"));
		return;
	}

	const cooldownKey = `${interaction.user.id}:${interaction.client.user?.id || "hsr"}`;
	const now = Date.now();
	const lastSentAt = messageCooldowns.get(cooldownKey) || 0;
	if (now - lastSentAt < 30_000) {
		const seconds = Math.ceil((30_000 - (now - lastSentAt)) / 1000);
		await replyEphemeral(interaction, tr("contact_Cooldown", { seconds }));
		return;
	}
	messageCooldowns.set(cooldownKey, now);

	const developers = await fetchDeveloperUsers(interaction);
	if (!developers.length) {
		await replyEphemeral(interaction, tr("contact_DeveloperUnavailable"));
		return;
	}

	const location = interaction.guild
		? `${interaction.guild.name} (${interaction.guild.id})\n<#${interaction.channelId}>`
		: null;

	let delivered = 0;
	for (const developer of developers) {
		try {
			const developerTr = createTranslator(
				await getResolvedUserLocale(developer.id)
			);
			const categoryKey = categoryKeys[category];
			const embed = new EmbedBuilder()
				.setColor(0x5865f2)
				.setTitle(developerTr("contact_NewMessage"))
				.setDescription(message)
				.addFields(
					{ name: developerTr("contact_User"), value: `${interaction.user.tag} (${interaction.user.id})` },
					{ name: developerTr("contact_Category"), value: categoryKey ? developerTr(categoryKey) : category, inline: true },
					{ name: developerTr("contact_Source"), value: location ?? developerTr("contact_DirectMessage"), inline: true }
				)
				.setThumbnail(interaction.user.displayAvatarURL({ size: 256 }))
				.setTimestamp()
				.setFooter({ text: developerTr("contact_SourceBot", { bot: interaction.client.user?.username || "HSR" }) });
			await developer.send({
				embeds: [embed],
				components: [replyButtonRow(interaction.user.id, developerTr)],
				files: files.map(file => ({ ...file })),
				allowedMentions: { parse: [] }
			});
			delivered++;
		} catch (error) {
			console.error(`Failed to send contact message to ${developer.id}:`, error);
		}
	}

	await replyEphemeral(
		interaction,
		delivered ? tr("contact_Sent") : tr("contact_SendFailed")
	);
}

export async function handleDeveloperInteraction(interaction: any): Promise<boolean> {
	if (!interaction.customId?.startsWith(`${CONTACT_PREFIX}:`)) return false;
	const tr = createTranslator(
		await getResolvedUserLocale(interaction.user.id, interaction.locale)
	);

	if (interaction.isModalSubmit() && interaction.customId === `${CONTACT_PREFIX}:form`) {
		await sendContactDevMessage(interaction);
		return true;
	}

	const [, action, userId] = interaction.customId.split(":");
	if (!userId || !/^\d{15,25}$/.test(userId)) return true;
	if (action === "continue" && interaction.isButton()) {
		if (interaction.user.id !== userId) {
			await interaction.reply({ content: tr("contact_ContinueNotYours"), flags: MessageFlags.Ephemeral }).catch(() => {});
			return true;
		}
		await showContactDevModal(interaction, tr);
		return true;
	}

	if (!isDeveloper(interaction.user.id)) {
		await interaction.reply({
			content: tr("contact_DeveloperOnly"),
			flags: MessageFlags.Ephemeral
		}).catch(() => {});
		return true;
	}

	if (action === "close" && interaction.isButton()) {
		await interaction.update({ components: [] }).catch(() => {});
		return true;
	}

	if (action === "reply" && interaction.isButton()) {
		const input = new TextInputBuilder()
			.setCustomId("reply")
			.setStyle(TextInputStyle.Paragraph)
			.setMaxLength(1800)
			.setRequired(true)
			.setPlaceholder(tr("contact_ReplyPlaceholder"));
		const modal = new ModalBuilder()
			.setCustomId(`${CONTACT_PREFIX}:modal:${userId}`)
			.setTitle(tr("contact_ReplyTitle"))
			.setLabelComponents(
				new LabelBuilder().setLabel(tr("contact_ReplyContent")).setTextInputComponent(input),
				new LabelBuilder()
					.setLabel(tr("contact_Attachments"))
					.setDescription(tr("contact_AttachmentsDesc"))
					.setFileUploadComponent(imageUpload())
			);
		await interaction.showModal(modal).catch(() => {});
		return true;
	}

	if (action === "modal" && interaction.isModalSubmit()) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
		const reply = interaction.fields.getTextInputValue("reply").trim();
		let files;
		try {
			files = await downloadImages(interaction);
		} catch {
			await replyEphemeral(interaction, tr("contact_ImagesOnly"));
			return true;
		}
		try {
			const user = await interaction.client.users.fetch(userId);
			const userTr = createTranslator(await getResolvedUserLocale(userId));
			await user.send({
				embeds: [
					new EmbedBuilder()
						.setColor(0x57f287)
						.setTitle(userTr("contact_DeveloperReply"))
						.setDescription(reply)
						.setTimestamp()
						.setFooter({ text: userTr("contact_SourceBot", { bot: interaction.client.user?.username || "HSR" }) })
				],
				components: [continueButton(user.id, userTr)],
				files: files.map(file => ({ ...file })),
				allowedMentions: { parse: [] }
			});
			await replyEphemeral(interaction, tr("contact_Replied"));
		} catch (error) {
			console.error(`Failed to reply to user ${userId}:`, error);
			await replyEphemeral(interaction, tr("contact_ReplyFailed")).catch(() => {});
		}
		return true;
	}

	return true;
}

export default {
	data: new SlashCommandBuilder()
		.setName("contact-dev")
		.setNameLocalizations({ "zh-TW": "聯絡開發者" })
		.setDescription("Contact the bot developers")
		.setDescriptionLocalizations({ "zh-TW": "聯絡機器人開發者" }),
	async execute(
		interaction: ChatInputCommandInteraction,
		tr: TranslationFunction
	) {
		await showContactDevModal(interaction, tr);
	}
};

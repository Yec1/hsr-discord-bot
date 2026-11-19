import { simulatorAutocomplete } from "../utilities/hsr/simulator/discord.js";
import { client, database } from "@/index.js";
import { Events } from "discord.js";
import {
	filterVersionChoices,
	getLastVersionChoices,
	getResolvedUserLocale
} from "@/utilities/index.js";
import { getLegacyAccounts } from "@/utilities/accountStore.js";
import { getCharacterAutocompleteOptions } from "@/utilities/hsr/atlas.js";
import { createTranslator } from "@/utilities/core/i18n.js";
import { drainPendingLogins } from "@/utilities/webhookLogin.js";

client.on(Events.InteractionCreate, async (interaction: any) => {
	if (!interaction.isAutocomplete()) return;

	const focusedOption = interaction.options.getFocused(true);
	const { name: optionName, value: userInput } = focusedOption;
	const locale = await getResolvedUserLocale(
		interaction.user.id,
		interaction.locale
	);

	if (interaction.commandName === "warp" && optionName === "banner") {
		await simulatorAutocomplete(interaction, locale);
		return;
	}
	if (optionName === "account") {
		// Drain any pending web-logins so newly bound accounts appear immediately.
		try {
			// Wait at most 1s (Discord's 3s autocomplete limit); the drain keeps
			// running in the background and a late rejection is swallowed.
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
		} catch {}

		const userAccounts = await getLegacyAccounts(database, interaction.user.id);
		if (!userAccounts) return;

		const choices = [];
		for (const account of userAccounts) {
			choices.push({
				name: `${account.uid} ${account.nickname ? `- ${account.nickname}` : ""}`,
				value: `${userAccounts.indexOf(account)}`
			});
		}

		await interaction.respond(choices);
		return;
	}

	if (optionName === "version") {
		const filteredChoices = userInput
			? filterVersionChoices(userInput)
			: getLastVersionChoices(25);

		const choices = filteredChoices.map(choice => ({
			name: locale === "en"
				? `${choice.value} - ${choice.name}`
				: `${choice.value} - ${choice.localName}`,
			value: choice.value
		}));

		await interaction.respond(choices);
		return;
	}

	if (optionName === "character") {
		const tr = createTranslator(locale);

		try {
			const choices = await getCharacterAutocompleteOptions(
				userInput,
				tr,
				locale
			);
			await interaction.respond(choices);
		} catch (error) {
			console.error("Error in character autocomplete:", error);
			await interaction.respond([]);
		}
		return;
	}
});

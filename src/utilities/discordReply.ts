import type { Interaction } from "discord.js";
import { MessageFlags, MessageFlagsBitField } from "discord.js";

function editPayload(options: any): any {
	if (!options || typeof options !== "object" || options.flags == null)
		return options;

	const flags = new MessageFlagsBitField(options.flags);
	flags.remove(MessageFlags.Ephemeral);

	const { flags: _initialFlags, ...payload } = options;
	return flags.bitfield ? { ...payload, flags: flags.bitfield } : payload;
}

export async function replyOrfollowUp(
	interaction: Interaction,
	options: any
): Promise<any> {
	if ("replied" in interaction && interaction.replied) {
		return interaction.editReply(editPayload(options));
	}
	if ("deferred" in interaction && interaction.deferred) {
		return interaction.editReply(editPayload(options));
	}
	if ("reply" in interaction) return interaction.reply(options);
}

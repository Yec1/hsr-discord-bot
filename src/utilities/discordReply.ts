import type { Interaction } from "discord.js";

export async function replyOrfollowUp(
	interaction: Interaction,
	options: any
): Promise<any> {
	if (
		("replied" in interaction && interaction.replied) ||
		("deferred" in interaction && interaction.deferred)
	) {
		const { flags: _flags, ...editOptions } = options;
		return interaction.editReply(editOptions);
	}
	if ("reply" in interaction) return interaction.reply(options);
}

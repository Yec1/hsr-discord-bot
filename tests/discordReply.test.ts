import { replyOrfollowUp } from "@/utilities/discordReply.js";

it("replaces a deferred placeholder instead of leaving it stuck", async () => {
	const interaction = {
		deferred: true,
		replied: false,
		editReply: jest.fn(async () => undefined),
		followUp: jest.fn(async () => undefined)
	} as any;

	await replyOrfollowUp(interaction, {
		content: "sign-in expired",
		flags: 64
	});

	expect(interaction.editReply).toHaveBeenCalledWith({
		content: "sign-in expired"
	});
	expect(interaction.followUp).not.toHaveBeenCalled();
});

it("also strips reply-only flags after the loading message was edited", async () => {
	const interaction = {
		deferred: true,
		replied: true,
		editReply: jest.fn(async () => undefined)
	} as any;

	await replyOrfollowUp(interaction, { content: "failed", flags: 64 });

	expect(interaction.editReply).toHaveBeenCalledWith({ content: "failed" });
});

import { replyOrfollowUp } from "@/utilities/discordReply";
import { MessageFlags } from "discord.js";

type FakeInteraction = {
	replied: boolean;
	deferred: boolean;
	reply: jest.Mock;
	editReply: jest.Mock;
	followUp: jest.Mock;
};

function makeInteraction(
	state: Pick<FakeInteraction, "replied" | "deferred">
): FakeInteraction {
	return {
		...state,
		reply: jest.fn().mockResolvedValue(undefined),
		editReply: jest.fn().mockResolvedValue(undefined),
		followUp: jest.fn().mockResolvedValue(undefined),
	};
}

describe("replyOrfollowUp", () => {
	it("sends a first reply for a fresh interaction", async () => {
		const interaction = makeInteraction({ replied: false, deferred: false });

		await replyOrfollowUp(interaction as any, { content: "error" });

		expect(interaction.reply).toHaveBeenCalledWith({ content: "error" });
		expect(interaction.editReply).not.toHaveBeenCalled();
		expect(interaction.followUp).not.toHaveBeenCalled();
	});

	it("edits the deferred reply instead of leaving the error unacknowledged", async () => {
		const interaction = makeInteraction({ replied: false, deferred: true });

		await replyOrfollowUp(interaction as any, {
			content: "error",
			flags: MessageFlags.Ephemeral,
		});

		expect(interaction.editReply).toHaveBeenCalledWith({ content: "error" });
		expect(interaction.reply).not.toHaveBeenCalled();
		expect(interaction.followUp).not.toHaveBeenCalled();
	});

	it("keeps non-ephemeral edit flags while removing the initial-only flag", async () => {
		const interaction = makeInteraction({ replied: true, deferred: true });

		await replyOrfollowUp(interaction as any, {
			content: "components v2",
			flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
		});

		expect(interaction.editReply).toHaveBeenCalledWith({
			content: "components v2",
			flags: MessageFlags.IsComponentsV2,
		});
	});

	it("edits an already replied interaction", async () => {
		const interaction = makeInteraction({ replied: true, deferred: false });

		await replyOrfollowUp(interaction as any, { content: "error" });

		expect(interaction.editReply).toHaveBeenCalledWith({ content: "error" });
		expect(interaction.reply).not.toHaveBeenCalled();
	});
});

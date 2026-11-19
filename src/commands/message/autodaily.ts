import { Message, EmbedBuilder } from "discord.js";
import autoDailySign from "@/utilities/hsr/autoDaily.js";
import type { TranslationFunction } from "@/types/index.js";

export default {
	name: "autodaily",
	execute: async (message: Message, args: string[], tr: TranslationFunction) => {
		const input = args[0]?.toLowerCase();

		if (!input) {
			return message.reply({
				content: tr("message_AutoDailyUsage")
			});
		}

		let label = "";
		let targetText = "";
		let manualHours: number[] = [];
		let triggerAll = false;

		if (input === "all") {
			triggerAll = true;
			label = tr("message_AutoDailyManualAll");
			targetText = tr("message_AutoDailyTodayAll");
		} else {
			const parsedHour = parseInt(input, 10);

			if (Number.isNaN(parsedHour) || parsedHour < 0 || parsedHour > 23) {
				return message.reply({
					content: tr("message_AutoDailyInvalidHour")
				});
			}

			const hourLabel = `${parsedHour.toString().padStart(2, "0")}:00`;
			manualHours = [parsedHour];
			label = tr("message_AutoDailyManualAt", { time: hourLabel });
			targetText = tr("message_AutoDailyTodayAt", { time: hourLabel });
		}

		await message.reply({ content: tr("message_AutoDailyStarting", { target: targetText }) });

		try {
			const stats = await autoDailySign({
				manualHours,
				all: triggerAll,
				label,
				initiatedBy: message.author.id
			});

			const lines = [
				tr("message_AutoDailyTarget", { target: targetText }),
				tr("message_AutoDailyTotal", { count: stats.total }),
				tr("message_AutoDailySuccess", { count: stats.success }),
				tr("message_AutoDailyAlreadySigned", { count: stats.signed }),
				tr("message_AutoDailySkipped", { count: stats.skipped }),
				tr("message_AutoDailyFailed", { count: stats.failed })
			];

			if (stats.total === 0) {
				lines.push(tr("message_AutoDailyNoAccounts"));
			}

			return message.reply({
				embeds: [
					new EmbedBuilder()
						.setColor(triggerAll ? 0x6bbf59 : 0x4c9aff)
						.setTitle(tr("message_AutoDailyComplete"))
						.setDescription(lines.join("\n"))
						.setTimestamp()
				]
			});
		} catch (error) {
			return message.reply({
				content: tr("message_AutoDailyError", { error: (error as Error).message })
			});
		}
	}
};

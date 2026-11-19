import { startSimulatorUpdates } from "../utilities/hsr/simulator/update.js";
import { startWebLoginSync } from "../utilities/webhookLogin.js";
import { client, cluster } from "@/index.js";
import { Events } from "discord.js";
import { startGuildCountTracking } from "../utilities/core/guildCount.js";
import Logger from "@/utilities/core/logger.js";
import autoDailySign from "@/utilities/hsr/autoDaily.js";
import autoRedeem from "@/utilities/hsr/autoRedeem.js";
import autoMimo from "@/utilities/hsr/autoMimo.js";
import {
	setupLeaderboardMaintenance,
	syncAllBoundAnomalyBadges
} from "@/utilities/hsr/profile.js";
import schedule from "node-schedule";
import { AUTO_REDEEM_CRON } from "@/utilities/core/redeemSchedule.js";
import { startOfficialWarpBackgroundSync } from "@/utilities/hsr/officialWarp.js";

let hourlyJob: schedule.Job | null = null;
let autoRedeemJob: schedule.Job | null = null;
let dailyJob: schedule.Job | null = null;
let isAutoRedeemRunning = false;
let isAutoDailyRunning = false;

async function runAutoRedeem(): Promise<void> {
	const logger = new Logger("自動兌換排程");
	if (isAutoRedeemRunning) {
		logger.info("上一輪自動兌換尚未完成，跳過本次觸發");
		return;
	}
	isAutoRedeemRunning = true;
	try {
		await autoRedeem();
	} catch (error: any) {
		logger.error(`自動兌換排程執行失敗: ${error?.message || error}`);
	} finally {
		isAutoRedeemRunning = false;
	}
}

async function runAutoDailySign(): Promise<void> {
	const logger = new Logger("自動簽到排程");
	if (isAutoDailyRunning) {
		logger.info("上一輪自動簽到尚未完成，跳過本次觸發");
		return;
	}
	isAutoDailyRunning = true;
	try {
		await autoDailySign();
	} catch (error: any) {
		logger.error(`自動簽到排程執行失敗: ${error?.message || error}`);
	} finally {
		isAutoDailyRunning = false;
	}
}

client.once(Events.ClientReady, async () => {
	startGuildCountTracking(client, cluster);
	new Logger("系統").success(`${client.user?.tag || "Bot"} 已經上線！`);
	if (cluster.id == 0) {
		startWebLoginSync();
		runAutoDailySign();
		runAutoRedeem();
		void autoMimo();
		schedule.scheduleJob("* * * * *", () => {
			void autoMimo();
		});
		setupLeaderboardMaintenance();
		void syncAllBoundAnomalyBadges();
		startOfficialWarpBackgroundSync();
		startSimulatorUpdates();

		if (!hourlyJob) {
			hourlyJob = schedule.scheduleJob("0 * * * *", function () {
				runAutoDailySign();
			});
		}

		if (!autoRedeemJob) {
			schedule.scheduleJob("* * * * *", () => {
				void autoRedeem(false).catch(error =>
					new Logger("自動兌換排程").error(String(error))
				);
			});

			autoRedeemJob = schedule.scheduleJob(AUTO_REDEEM_CRON, function () {
				runAutoRedeem();
			});
		}

		if (!dailyJob) {
			dailyJob = schedule.scheduleJob("0 8 * * *", function () {
				setupLeaderboardMaintenance();
				void syncAllBoundAnomalyBadges();
			});
		}
	}
});

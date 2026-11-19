import { claimDaily } from "./dailyClaim.js";
import { dailyAwardAt } from "../core/dailyRewards.js";
import { client, cluster, database } from "@/index.js";
import { QuickDB } from "quick.db";
import {
	EmbedBuilder,
	Client,
	AttachmentBuilder
} from "discord.js";
import { HonkaiStarRail, LanguageEnum } from "@yeci226/hoyoapi";
import Logger from "@/utilities/core/logger.js";
import {
	createTranslator,
	resolveBotLocale
} from "@/utilities/core/i18n.js";
import {
	getUserCookie,
	getUserLang,
	autoRefreshCookie
} from "@/utilities/index.js";
import {
	sendRestMessage,
	sendRestDm
} from "@/utilities/core/sendRestMessage.js";
import {
	deliverAutoDailyPayload,
	normalizeAutoDailyNotifyType,
	resolveAndPersistAutoDailyGuildId,
	type AutoDailyNotifyType
} from "@/utilities/core/autoDailyNotification.js";
import {
	getCharacter,
	getLegacyAccounts,
	markHoyolabInvalid
} from "@/utilities/accountStore.js";
import {
	isDailyAccountExpiredError,
	isDailyAuthenticationError,
	shouldAttemptScheduledDaily,
	shouldInvalidateGeneralAfterDailyRefresh,
	shouldMarkScheduledDailyProcessed,
	readDailyRetryState,
	shouldRetryScheduledDaily,
	nextDailyRetryState,
	type DailyAuthErrorLike
} from "@/utilities/hsr/autoDailyPolicy.js";
import { recoverScheduledDailyValidity } from "@/utilities/hsr/scheduledDailyRecovery.js";
import {
	getDailyAuthAccountKey,
	hasLegacyInvalidProbeCompleted,
	markLegacyInvalidProbeCompleted
} from "@/utilities/core/dailyAuthState.js";
import {
	buildHSRDailyCard,
	HSRDailyCardPayload
} from "@/utilities/canvas/dailyCard.js";

interface Config {
	API_TIMEOUT: number;
	USER_TIMEOUT: number;
	DEFAULT_LANGUAGE: string;
}

interface LanguageMapping {
	[key: string]: LanguageEnum;
}

interface Stats {
	total: number;
	success: number;
	failed: number;
	signed: number;
	skipped: number;
}

interface AutoDailyOptions {
	manualHours?: number[];
	label?: string;
	all?: boolean;
	force?: boolean;
	initiatedBy?: string;
}

interface DailyData {
	[key: string]: {
		channelId: string;
		guildId?: string;
		tag: string;
		time?: string;
		notifyType?: "dm" | "channel";
	};
}

interface Account {
	cookie: string;
	uid: string;
}


interface MessageData {
	content: string;
	embeds: EmbedBuilder[];
}

const CONFIG: Config = {
	API_TIMEOUT: 10000,
	USER_TIMEOUT: 60000,
	DEFAULT_LANGUAGE: "en"
};

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	let timeout: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<T>((_, reject) => {
				timeout = setTimeout(
					() => reject(new Error(`Request timed out after ${ms}ms`)),
					ms
				);
			})
		]);
	} finally {
		if (timeout) clearTimeout(timeout);
	}
}

const LANGUAGE_MAPPING: LanguageMapping = {
	tw: LanguageEnum.TRADIIONAL_CHINESE,
	cn: LanguageEnum.SIMPLIFIED_CHINESE,
	vi: LanguageEnum.VIETNAMESE,
	jp: LanguageEnum.JAPANESE,
	kr: LanguageEnum.KOREAN,
	fr: LanguageEnum.FRENCH,
	default: LanguageEnum.ENGLISH
};

export class AutoDailySignSystem {
	private client: Client;
	private db: QuickDB;
	private logger: Logger;
	private stats: Stats;
	// Per-user failure bookkeeping for the user currently being processed.
	private noticeAlreadySent = false;
	private warnedBefore = false;
	private warnedThisRun = false;
	private noticeSentThisRun = false;

	constructor(client: Client) {
		this.client = client;
		this.db = database;
		this.logger = new Logger("自動簽到");
		this.stats = { total: 0, success: 0, failed: 0, signed: 0, skipped: 0 };
	}

	beginUserRun(rawRetryState: unknown, dateKey: string): void {
		const state = readDailyRetryState(rawRetryState, dateKey);
		this.noticeAlreadySent = state?.noticeSent === true;
		this.warnedBefore = state?.warned === true;
		this.warnedThisRun = false;
		this.noticeSentThisRun = false;
	}

	endUserRun(): { noticeSent: boolean; warned: boolean } {
		return {
			noticeSent: this.noticeSentThisRun,
			warned: this.warnedThisRun
		};
	}

	/** Skipped/invalid-account warnings: at most once per user per day; repeats dropped. */
	private warnOnce(message: string): void {
		if (this.warnedBefore) return;
		this.warnedThisRun = true;
		this.logger.warn(message);
	}

	/** Failure notices: at most once per user per day. */
	private claimFailureNotice(): boolean {
		if (this.noticeAlreadySent || this.noticeSentThisRun) return false;
		this.noticeSentThisRun = true;
		return true;
	}

	logStart(label: string, initiatedBy?: string): void {
		const message = `${label} 自動簽到`;
		if (initiatedBy) {
			this.logger.command(`手動觸發者 ${initiatedBy}，開始 ${message}`);
		} else {
			this.logger.success(`開始 ${message}`);
		}
	}

	getLanguage(locale: string): LanguageEnum {
		return (LANGUAGE_MAPPING[locale] ||
			LANGUAGE_MAPPING.default ||
			LanguageEnum.ENGLISH) as any;
	}

	// 檢查是否為可跳過的錯誤
	isSkippableError(errorMessage: string): boolean {
		const skipPatterns = [
			"尚未登入",
			"尚未登录",
			"Not logged in",
			"未登入",
			"未登录",
			"登入失敗",
			"登录失败",
			"Login failed",
			"Cookie 已過期",
			"Cookie 已过期",
			"Cookie expired",
			"無效的 Cookie",
			"无效的 Cookie",
			"Invalid cookie"
		];

		return skipPatterns.some(pattern =>
			errorMessage.toLowerCase().includes(pattern.toLowerCase())
		);
	}

	getBackfillHours(currentHour: number, signedHour: number[]): number[] {
		const backfillHours = [];
		for (let i = 0; i < currentHour; i++) {
			if (!signedHour.includes(i)) {
				backfillHours.push(i);
			}
		}
		return backfillHours;
	}

	async processDailySign(
		userId: string,
		dailyData: DailyData,
		options: { allowLegacyInvalidRecovery?: boolean } = {
			allowLegacyInvalidRecovery: false
		}
	): Promise<boolean> {
		const accounts = await getLegacyAccounts(this.db, userId);
		if (accounts.length === 0) {
			return false;
		}

		const userLang = resolveBotLocale(
			await getUserLang(userId),
			CONFIG.DEFAULT_LANGUAGE
		);
		const tr = createTranslator(userLang);
		const notificationConfig =
			dailyData[userId] || ({} as DailyData[string]);
		const notifyType = normalizeAutoDailyNotifyType(
			notificationConfig.notifyType
		);
		if (notifyType === "channel") {
			await resolveAndPersistAutoDailyGuildId(
				this.client,
				this.db,
				userId,
				notificationConfig as any
			);
		}
		const channelId = notificationConfig.channelId || "";
		const tag = notificationConfig.tag === "true" ? `<@${userId}>` : "";

		const successBefore = this.stats.success;
		const signedBefore = this.stats.signed;
		let legacyProbeCompleted = false;

		for (
			let accountIndex = 0;
			accountIndex < accounts.length;
			accountIndex++
		) {
			let legacyProbe = false;
			try {
				const account = accounts[accountIndex]!;
				const accountKey = getDailyAuthAccountKey(
					account.cookie,
					account.uid
				);
				const legacyInvalidProbeCompleted =
					account.invalid === true
						? await hasLegacyInvalidProbeCompleted(
								this.db,
								userId,
								accountKey
							)
						: false;
				legacyProbe =
					account.invalid === true &&
					!legacyInvalidProbeCompleted &&
					options.allowLegacyInvalidRecovery === true;
				const notifyAuthFailure = account.invalid !== true || legacyProbe;
				if (
					!shouldAttemptScheduledDaily(
						{ ...account, legacyInvalidProbeCompleted },
						options
					)
				) {
					this.stats.skipped++;
					this.warnOnce(
						account.invalid === true && legacyInvalidProbeCompleted
							? `[User ${userId}] Account #${accountIndex} confirmed generally invalid; skip daily`
							: account.invalid === true
								? `[User ${userId}] Account #${accountIndex} legacy invalid is waiting for its original scheduled hour`
								: `[User ${userId}] Account #${accountIndex} skipped from scheduled daily: missing UID or Cookie`
					);
					continue;
				}

				const cookie = account.cookie;
				const uid = account.uid;

				await this.performSignIn(
					{ cookie, uid },
					userLang,
					userId,
					channelId,
					tag,
					tr,
					accountIndex,
					legacyProbe,
					notifyAuthFailure,
					notifyType
				);
			} catch (error) {
				const errorMessage = (error as Error).message;

				if (
					legacyProbe &&
					isDailyAuthenticationError(error as DailyAuthErrorLike)
				) {
					legacyProbeCompleted = true;
				}

				if (this.isSkippableError(errorMessage)) {
					this.stats.skipped++;
				} else {
					this.stats.failed++;
				}
			}
		}

		return shouldMarkScheduledDailyProcessed({
			success: this.stats.success - successBefore,
			alreadySigned: this.stats.signed - signedBefore,
			legacyProbeCompleted
		});
	}

	async getDiscordNickname(userId: string, tr: any): Promise<string> {
		try {
			const user = await this.client.users.fetch(userId);
			return user.displayName || user.username || tr("common_Trailblazer");
		} catch {
			return tr("common_Trailblazer");
		}
	}

	private async sendDailyAuthExpiredMessage(
		channelId: string,
		tag: string,
		tr: any,
		uid: string,
		userId: string,
		notifyType: AutoDailyNotifyType
	): Promise<void> {
		if (!this.claimFailureNotice()) return;
		try {
			await this.sendErrorMessage(
				channelId,
				{
					content: tag,
					embeds: [
						new EmbedBuilder()
							.setColor("#E76161")
							.setTitle(tr("daily_AuthExpiredTitle"))
							.setDescription(
								`- \`${uid}\`: ${tr("daily_AuthExpiredDesc")}`
							)
					]
				},
				userId,
				notifyType
			);
		} catch (notificationError) {
			this.logger.error(
				`簽到帳號失效通知發送失敗 (User: ${userId}): ${notificationError}`
			);
		}
	}

	async performSignIn(
		account: Account,
		userLang: string,
		userId: string,
		channelId: string,
		tag: string,
		tr: any,
		accountIndex: number,
		legacyProbe: boolean,
		notifyAuthFailure: boolean,
		notifyType: AutoDailyNotifyType
	): Promise<boolean> {
		this.stats.total++;

		const hsr = new HonkaiStarRail({
			uid: parseInt(account.uid),
			cookie: account.cookie,
			lang: this.getLanguage(userLang)
		});

		const nickname = await this.getDiscordNickname(userId, tr);

		const signAndNotify = async (dailyClient: HonkaiStarRail): Promise<boolean> => {
			const { info, reward, rewards, status } = await claimDaily(dailyClient);
            if (!rewards.awards.length) this.logger.warn(`Daily rewards unavailable: date=${info.today} month=${reward.month}; sign-in=${status}`);
			const mkReward = (offset: number) => {
				const item = dailyAwardAt(info, rewards, offset);
				return item ? { name: item.name, count: item.cnt, icon: item.icon } : undefined;
			};
			if (status === "success") this.stats.success++;
			else this.stats.signed++;
			await recoverScheduledDailyValidity(this.db, userId, account.uid, { markLegacyProbeDone: legacyProbe });
			return this.sendSuccessMessage(channelId, {
				locale: resolveBotLocale(userLang), uid: account.uid, nickname, status,
				totalDays: info.total_sign_day, month: reward.month, signDate: info.today, signCntMissed: info.sign_cnt_missed,
				...(mkReward(-1) ? { yesterdayReward: { ...mkReward(-1)!, claimed: true } } : {}),
				todayReward: mkReward(0), nextRewards: [mkReward(1), mkReward(2), mkReward(3)],
			}, tag, userId, notifyType);
		};
		try {
			return await signAndNotify(hsr);
		} catch (error: any) {
			let errorMessage = error.message || "";

			const authenticationError = isDailyAuthenticationError(error);
			if (isDailyAccountExpiredError(error)) {
				const binding = await getCharacter(
					this.db,
					userId,
					account.uid
				);
				if (binding) {
					await markHoyolabInvalid(
						this.db,
						userId,
						binding.hoyolab.ltuid_v2,
						true
					);
				}
				await markLegacyInvalidProbeCompleted(
					this.db,
					userId,
					getDailyAuthAccountKey(account.cookie, account.uid)
				);
				if (notifyAuthFailure) {
					await this.sendDailyAuthExpiredMessage(
						channelId,
						tag,
						tr,
						account.uid,
						userId,
						notifyType
					);
				}
				throw new Error(errorMessage);
			}

			let refreshSucceeded = false;
			let refreshError: DailyAuthErrorLike | undefined;
			let retryError: DailyAuthErrorLike | undefined;

			// 只有簽到端點本身明確認證失效時才嘗試刷新
			if (authenticationError) {
				let refreshResult: Awaited<
					ReturnType<typeof autoRefreshCookie>
				>;
				try {
					refreshResult = await withTimeout(
						autoRefreshCookie(userId, accountIndex, account.cookie),
						CONFIG.API_TIMEOUT
					);
				} catch (refreshFailureError) {
					const refreshFailure = refreshFailureError as DailyAuthErrorLike;
					refreshError = refreshFailure;
					refreshResult = {
						success: false,
						message: String(
							(refreshFailure as Error).message || refreshFailure
						)
					};
				}
				if (!refreshResult.success && !refreshError) {
					refreshError = { message: refreshResult.message };
				}

				if (refreshResult.success) {
					refreshSucceeded = true;
					const newCookie =
						refreshResult.newCookie ||
						(await getUserCookie(userId, accountIndex)) ||
						account.cookie;

					// 重試一次
					const retryHsr = new HonkaiStarRail({
						uid: parseInt(account.uid),
						cookie: newCookie,
						lang: this.getLanguage(userLang)
					});

					try {
						return await signAndNotify(retryHsr);
					} catch (caughtRetryError: any) {
						retryError = caughtRetryError;
						errorMessage = caughtRetryError.message;
					}
				}

				if (
					shouldInvalidateGeneralAfterDailyRefresh({
						initialError: error,
						refreshSucceeded,
						...(refreshError ? { refreshError } : {}),
						...(retryError ? { retryError } : {})
					})
				) {
					const binding = await getCharacter(
						this.db,
						userId,
						account.uid
					);
					if (binding) {
						await markHoyolabInvalid(
							this.db,
							userId,
							binding.hoyolab.ltuid_v2,
							true
						);
					}
					this.warnOnce(
						`[User ${userId}] Account #${accountIndex} daily authentication remains invalid after refresh attempt`
					);
				} else if (!refreshSucceeded) {
					this.warnOnce(
						`[User ${userId}] Account #${accountIndex} Cookie refresh failed; general validity unchanged: ${refreshResult.message}`
					);
				}
			}

			const isTokenError = isDailyAuthenticationError(
				retryError ?? error
			);

			if (isTokenError) {
				const binding = await getCharacter(
					this.db,
					userId,
					account.uid
				);
				if (binding) {
					await markHoyolabInvalid(
						this.db,
						userId,
						binding.hoyolab.ltuid_v2,
						true
					);
				}
				await markLegacyInvalidProbeCompleted(
					this.db,
					userId,
					getDailyAuthAccountKey(account.cookie, account.uid)
				);
				if (notifyAuthFailure) {
					await this.sendDailyAuthExpiredMessage(
						channelId,
						tag,
						tr,
						account.uid,
						userId,
						notifyType
					);
				}
				this.warnOnce(
					`[用戶 ${userId}] 帳號 #${accountIndex} HoYoLAB 登入已失效，要求重新綁定`
				);
				throw new Error(errorMessage);
			}

			if (this.claimFailureNotice())
			await this.sendErrorMessage(
				channelId,
				{
					content: tag,
					embeds: [
						new EmbedBuilder()
							.setColor("#E76161")
							.setTitle(`${tr("Auto")}${tr("daily_Failed")}`)
							.setDescription(
								`- \`${account.uid}\`: ${errorMessage}`
							)
					]
				},
				userId,
				notifyType
			);

			throw new Error(`API 錯誤: ${errorMessage}`);
		}
	}

	async sendSuccessMessage(
		channelId: string,
		cardData: HSRDailyCardPayload,
		content: string,
		userId?: string,
		notifyType: unknown = "channel"
	): Promise<boolean> {
		let cardFile: { buffer: string; name: string } | null = null;
		try {
			const buf = await buildHSRDailyCard(cardData);
			cardFile = {
				buffer: buf.toString("base64"),
				name: "daily-hsr.png"
			};
		} catch (e) {
			this.logger.error(`Daily canvas card 生成失敗: ${e}`);
		}

		const payload = cardFile
			? { ...(content && { content }) }
			: (() => {
					const tr = createTranslator(cardData.locale);
					const statusText =
						cardData.status === "already_signed"
							? tr("daily_Signed")
							: tr("daily_SignSuccess");
					return {
						content: [
							content,
							tr("daily_FallbackSummary", {
								nickname: cardData.nickname,
								status: statusText,
								days: cardData.totalDays
							}),
                            cardData.todayReward ? `${tr("card_Today")}: ${cardData.todayReward.name}${cardData.todayReward.count === undefined ? "" : ` ×${cardData.todayReward.count}`}` : undefined
						]
							.filter(Boolean)
							.join("\n")
					};
				})();
		const fileArg = cardFile
			? {
					buffer: Buffer.from(cardFile.buffer, "base64"),
					name: cardFile.name
				}
			: undefined;
		const restPayloadSuccess: { content?: string; embeds?: object[] } = {};
		let delivered = false;
		if ((payload as any).content)
			restPayloadSuccess.content = (payload as any).content;

		try {
			const method = await deliverAutoDailyPayload(
				notifyType,
				async () => {
					if (!channelId) throw new Error("Missing notification channelId");
					await sendRestMessage(channelId, restPayloadSuccess, fileArg);
				},
				async () => {
					if (!userId) throw new Error("Missing notification userId");
					await sendRestDm(userId, restPayloadSuccess, fileArg);
				}
			);
			delivered = true;
			this.logger.info(
				`[通知] 發送成功 (User: ${userId ?? "?"}) method=${method}${method === "channel" ? ` channelId=${channelId}` : ""}`
			);
		} catch (deliveryError) {
			this.logger.error(
				`自動簽到通知發送失敗，不切換通知方式 (User: ${userId ?? "?"}, method=${normalizeAutoDailyNotifyType(notifyType)}): ${(deliveryError as any)?.stack ?? deliveryError}`
			);
		}
		return delivered;
	}

	async sendErrorMessage(
		channelId: string,
		messageData: MessageData,
		userId?: string,
		notifyType: unknown = "channel"
	): Promise<void> {
		const restPayload: { content?: string; embeds?: object[] } = {};
		const msgContent =
			typeof messageData.content === "string"
				? messageData.content
				: undefined;
		if (msgContent) restPayload.content = msgContent;
		if (Array.isArray((messageData as any).embeds))
			restPayload.embeds = (messageData as any).embeds;

		try {
			await deliverAutoDailyPayload(
				notifyType,
				async () => {
					if (!channelId) throw new Error("Missing notification channelId");
					await sendRestMessage(channelId, restPayload);
				},
				async () => {
					if (!userId) throw new Error("Missing notification userId");
					await sendRestDm(userId, restPayload);
				}
			);
		} catch (deliveryError) {
			this.logger.error(
				`自動簽到錯誤通知發送失敗，不切換通知方式 (User: ${userId ?? "?"}, method=${normalizeAutoDailyNotifyType(notifyType)}): ${(deliveryError as any)?.stack ?? deliveryError}`
			);
		}
	}

	async updateStatistics(startTime: number, label: string): Promise<void> {
		const endTime = Date.now();
		const duration = (endTime - startTime) / 1000;
		const averageTime =
			this.stats.total > 0 ? duration / this.stats.total : 0;

		this.logger.success(
			`已完成 ${label} 自動簽到: ${this.stats.total} 總數, ` +
				`${this.stats.success} 成功, ${this.stats.signed} 已簽到, ` +
				`${this.stats.skipped} 跳過, ${this.stats.failed} 失敗, ${duration.toFixed(3)} 秒, 平均 ${averageTime.toFixed(3)} 秒`
		);

	}

	getStats(): Stats {
		return { ...this.stats };
	}
}

export default async function autoDailySign(
	options: AutoDailyOptions = {}
): Promise<Stats> {
	const system = new AutoDailySignSystem(client);

	const normalizedManualHours =
		options.manualHours
			?.map(hour => Number(hour))
			.filter(
				hour => Number.isInteger(hour) && hour >= 0 && hour <= 23
			) ?? [];
	const manualMode = Boolean(options.all) || normalizedManualHours.length > 0;

	const dailyData = (await (system as any).db.get("autoDaily")) as DailyData;
	const hasDailyData =
		dailyData && Object.keys(dailyData).length > 0 ? true : false;

	const getHourInTimezone = (timeZone: string): number => {
		const parts = new Intl.DateTimeFormat("en-GB", {
			timeZone,
			hour: "2-digit",
			hour12: false
		}).formatToParts(new Date());
		const hourStr = parts.find(p => p.type === "hour")?.value || "00";
		return parseInt(hourStr, 10);
	};

	const getDateKeyInTimezone = (timeZone: string): string => {
		const parts = new Intl.DateTimeFormat("en-CA", {
			timeZone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit"
		}).formatToParts(new Date());
		const y = parts.find(p => p.type === "year")?.value || "0000";
		const m = parts.find(p => p.type === "month")?.value || "01";
		const d = parts.find(p => p.type === "day")?.value || "01";
		return `${y}-${m}-${d}`;
	};

	const normalizeTimeZone = (tz?: string): string => {
		if (typeof tz === "string" && tz.includes("/")) return tz;
		return "Asia/Taipei";
	};

	const taipeiHour = getHourInTimezone("Asia/Taipei");
	const defaultLabel = `${taipeiHour.toString().padStart(2, "0")}:00`;
	const label = options.label || defaultLabel;
	const startTime = Date.now();

	if (!hasDailyData) {
		if (manualMode) {
			system.logStart(label, options.initiatedBy);
			await system.updateStatistics(startTime, label);
		}
		return system.getStats();
	}

	system.logStart(label, options.initiatedBy);

	for (const userId of Object.keys(dailyData)) {
		const userCfg = dailyData[userId] || ({} as any);
		const scheduledTimeStr = userCfg.time || "13";
		const parsedTime = parseInt(scheduledTimeStr, 10);
		const scheduledTime =
			parsedTime === 24 ? 0 : Number.isNaN(parsedTime) ? 13 : parsedTime;
		const timeZone = normalizeTimeZone((userCfg as any).timeZone);

		const userHour = getHourInTimezone(timeZone);
		const userDateKey = getDateKeyInTimezone(timeZone);

		const lastSignedDateKey = await (system as any).db.get(
			`lastSignedDate:${userId}`
		);
		const signedToday = lastSignedDateKey === userDateKey;

		const shouldProcessManual =
			Boolean(options.all) ||
			normalizedManualHours.includes(scheduledTime);
		const shouldProcessAuto =
			!manualMode &&
			Number.isFinite(scheduledTime) &&
			userHour >= scheduledTime;

		if (manualMode) {
			if (!shouldProcessManual) {
				continue;
			}
		} else if (!shouldProcessAuto) {
			continue;
		}

		const retryKey = `autoDailyRetry:${userId}`;
		const rawRetryState = await (system as any).db.get(retryKey);
		if (!manualMode) {
			if (signedToday && !options.force) {
				continue;
			}
			if (!shouldRetryScheduledDaily(rawRetryState, userDateKey, Date.now())) {
				continue;
			}
		}

		system.beginUserRun(rawRetryState, userDateKey);
		let processed = false;
		try {
			processed = await withTimeout(
				system.processDailySign(userId, dailyData, {
					allowLegacyInvalidRecovery:
						!manualMode && userHour === scheduledTime
				}),
				CONFIG.USER_TIMEOUT
			);
			if (processed) {
				await (system as any).db.set(
					`lastSignedDate:${userId}`,
					userDateKey
				);
			}
		} catch (error) {
			(system as any).logger.error(
				`處理用戶 ${userId} 時發生錯誤: ${(error as Error).message}`
			);
		}

		try {
			if (processed) {
				if (rawRetryState !== undefined && rawRetryState !== null)
					await (system as any).db.delete(retryKey);
			} else if (!manualMode) {
				await (system as any).db.set(
					retryKey,
					nextDailyRetryState(
						rawRetryState,
						userDateKey,
						Date.now(),
						false,
						system.endUserRun()
					)
				);
			}
		} catch (stateError) {
			(system as any).logger.error(
				`儲存用戶 ${userId} 簽到重試狀態失敗: ${(stateError as Error).message}`
			);
		}
	}

	await system.updateStatistics(startTime, label);
	return system.getStats();
}

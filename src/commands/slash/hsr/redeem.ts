import { recordedRedeemCodes, recordManualRedeem, classifyRedeem } from "../../../utilities/core/redeemEngine.js";
import {
	ChatInputCommandInteraction,
	SlashCommandBuilder,
	EmbedBuilder,
	MessageFlags
} from "discord.js";
import {
	failedReply,
	getRedeemCodes,
	getRandomColor,
	getUserUid,
	updateCookie,
	autoRefreshCookie
} from "@/utilities/index.js";
import Logger from "@/utilities/core/logger.js";
import type { TranslationFunction } from "@/types/index.js";
import type { BotLocale } from "@/utilities/core/i18n.js";
import { resolveBotLocale, toHoyoLabLocale } from "@/utilities/core/i18n.js";
import { database } from "@/index.js";
import {
	getLegacyAccountAtIndex,
	getLegacyAccounts
} from "@/utilities/accountStore.js";

import {
	buildHSRRedeemCards,
	type HSRRedeemAccountResult
} from "@/utilities/canvas/redeemCard.js";
import {
	accountPacer,
	REDEEM_COOLDOWN_MS
} from "@/utilities/hsr/redeemPacing.js";

/** Cookie maintenance the user does not need to wait for. */
function inBackground(label: string, work: () => Promise<unknown>): void {
	void work().catch(e =>
		new Logger("Redeem").error(`${label}: ${(e as any)?.message}`)
	);
}

interface RedeemCode {
	code: string;
	status?: string;
	message?: string;
	rewards?: string;
}

interface RedeemResult {
	status: string;
	message: string;
}

interface ProgressEmbedData {
	codes: RedeemCode[];
	currentIndex: number;
	tr: (key: string, params?: any) => string;
}


type RedeemCardStatus =
	| "success"
	| "already_claimed"
	| "invalid"
	| "failed";

function toRedeemCardStatus(status?: string): RedeemCardStatus {
	switch (status) {
		case "success":
			return "success";
		case "already":
		case "already_claimed":
			return "already_claimed";
		case "invalid":
			return "invalid";
		default:
			return "failed";
	}
}

// Discord allows at most 10 attachments per message.
const MAX_FILES_PER_MESSAGE = 10;

async function editRedeemResultCard(
	interaction: ChatInputCommandInteraction,
	locale: BotLocale,
	account: HSRRedeemAccountResult
): Promise<void> {
	const pages = await buildHSRRedeemCards(account, locale);
	const files = pages.map((attachment, index) => ({
		attachment,
		name: `redeem-hsr-${index + 1}.png`
	}));

	await interaction.editReply({
		embeds: [],
		files: files.slice(0, MAX_FILES_PER_MESSAGE)
	});
	for (
		let start = MAX_FILES_PER_MESSAGE;
		start < files.length;
		start += MAX_FILES_PER_MESSAGE
	) {
		await interaction.followUp({
			files: files.slice(start, start + MAX_FILES_PER_MESSAGE),
			flags: MessageFlags.Ephemeral
		});
	}
}

function getCookieFieldValue(cookie: string, key: string): string {
	const match = cookie.match(new RegExp(`(?:^|;\\s*)${key}=([^;]*)`));
	return (match?.[1] || "").trim();
}

function hasValidRedeemToken(cookie: string): boolean {
	return Boolean(
		getCookieFieldValue(cookie, "cookie_token_v2") ||
		getCookieFieldValue(cookie, "cookie_token")
	);
}

async function redeemCodeDirect(
	uid: string,
	cookie: string,
	code: string,
	locale: BotLocale
): Promise<{ retcode: number; message: string }> {
	let region = "prod_official_asia";
	if (uid.startsWith("6")) region = "prod_official_usa";
	else if (uid.startsWith("7")) region = "prod_official_eur";
	else if (uid.startsWith("8")) region = "prod_official_asia";
	else if (uid.startsWith("9")) region = "prod_official_cht";

	const url =
		"https://sg-hkrpg-api.hoyoverse.com/common/apicdkey/api/webExchangeCdkeyRisk";
	const params = new URLSearchParams({
		uid: String(uid),
		region,
		lang: toHoyoLabLocale(locale),
		cdkey: code,
		game_biz: "hkrpg_global",
		t: String(Date.now())
	});

	const response = await fetch(`${url}?${params.toString()}`, {
		method: "POST",
		headers: {
			cookie: cookie,
			"x-rpc-signgame": "hkrpg",
			"x-rpc-app_id": "c9oqaq3s3gu8",
			"x-rpc-client_type": "4"
		}
	});

	const result = (await response.json()) as any;
	return { retcode: result.retcode ?? -1, message: result.message ?? "" };
}

export default {
	data: new SlashCommandBuilder()
		.setName("codes")
		.setDescription("Redeem codes for rewards")
		.setNameLocalizations({
			"zh-TW": "兌換碼"
		})
		.setDescriptionLocalizations({
			"zh-TW": "兌換代碼獲取獎勵"
		})
		.addSubcommand(subcommand =>
			subcommand
				.setName("list")
				.setDescription("Check available codes")
				.setNameLocalizations({
					"zh-TW": "列表"
				})
				.setDescriptionLocalizations({
					"zh-TW": "查看當前可用兌換碼"
				})
				.addStringOption(option =>
					option
						.setName("account")
						.setDescription("...")
						.setNameLocalizations({
							"zh-TW": "帳號"
						})
						.setRequired(false)
						.setAutocomplete(true)
				)
		)
		.addSubcommand(subcommand =>
			subcommand
				.setName("redeem")
				.setDescription("...")
				.setNameLocalizations({
					"zh-TW": "兌換"
				})
				.setDescriptionLocalizations({
					"zh-TW": "..."
				})
				.addStringOption(option =>
					option
						.setName("code")
						.setDescription("Enter the code to redeem")
						.setNameLocalizations({
							"zh-TW": "禮包碼"
						})
						.setDescriptionLocalizations({
							"zh-TW": "在這裡輸入要兌換的禮包碼"
						})
						.setRequired(true)
				)
				.addStringOption(option =>
					option
						.setName("account")
						.setDescription("...")
						.setNameLocalizations({
							"zh-TW": "帳號"
						})
						.setRequired(false)
						.setAutocomplete(true)
				)
				.addUserOption(option =>
					option
						.setName("user")
						.setDescription("Help other user redeem code")
						.setNameLocalizations({
							"zh-TW": "使用者"
						})
						.setDescriptionLocalizations({
							"zh-TW": "幫其他使用者兌換代碼"
						})
						.setRequired(false)
				)
		)
		.addSubcommand(subcommand =>
			subcommand
				.setName("redeemall")
				.setDescription("...")
				.setNameLocalizations({
					"zh-TW": "兌換全部"
				})
				.setDescriptionLocalizations({
					"zh-TW": "..."
				})
				.addStringOption(option =>
					option
						.setName("account")
						.setDescription("...")
						.setNameLocalizations({
							"zh-TW": "帳號"
						})
						.setRequired(false)
						.setAutocomplete(true)
				)
				.addUserOption(option =>
					option
						.setName("user")
						.setDescription("Help other user redeem code")
						.setNameLocalizations({
							"zh-TW": "使用者"
						})
						.setDescriptionLocalizations({
							"zh-TW": "幫其他使用者兌換代碼"
						})
						.setRequired(false)
				)
		)
		.addSubcommand(subcommand =>
			subcommand
				.setName("autoredeem")
				.setDescription(
					"Automatic when theres available codes, messages will be sent wherever command used!"
				)
				.setNameLocalizations({
					"zh-TW": "自動兌換"
				})
				.setDescriptionLocalizations({
					"zh-TW": "自動兌換代碼，訊息會在使用指令的地方自動發送！"
				})
				.addStringOption(option =>
					option
						.setName("enable")
						.setDescription("...")
						.setNameLocalizations({
							"zh-TW": "開啟"
						})
						.setDescriptionLocalizations({
							"zh-TW": "..."
						})
						.setRequired(true)
						.addChoices(
							{
								name: "On",
								name_localizations: {
									"zh-TW": "開啟"
								},
								value: "on"
							},
							{
								name: "Off",
								name_localizations: {
									"zh-TW": "關閉"
								},
								value: "off"
							}
						)
				)
				.addStringOption(option =>
					option
						.setName("tag")
						.setDescription(
							"Whether mark in the automatic redeem, turn on this also turn on the automatic redeem"
						)
						.setNameLocalizations({
							"zh-TW": "標註"
						})
						.setDescriptionLocalizations({
							"zh-TW":
								"是否在自動兌換中標註，開啟這個也相當於開啟了自動兌換"
						})
						.setRequired(false)
						.addChoices(
							{
								name: "On",
								name_localizations: {
									"zh-TW": "開啟"
								},
								value: "true"
							},
							{
								name: "Off",
								name_localizations: {
									"zh-TW": "關閉"
								},
								value: "false"
							}
						)
				)
		),
	/**
	 *
	 * @param {ChatInputCommandInteraction} interaction
	 * @param {TranslationFunction} tr
	 */
	async execute(
		interaction: ChatInputCommandInteraction,
		tr: TranslationFunction,
		preferredLocale?: BotLocale
	) {
		const locale = resolveBotLocale(preferredLocale, interaction.locale);
		const subcommand = interaction.options.getSubcommand();
		// Fetch the code list while Discord acknowledges the interaction.
		const codesPromise: Promise<RedeemCode[]> | null =
			subcommand === "autoredeem" ? null : getRedeemCodes();
		codesPromise?.catch(() => {});
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		if (subcommand == "list") {
			const accountIndex = parseInt(
				interaction.options.getString("account") || "0"
			);
			const codes = (await codesPromise)!;
			const uid = await getUserUid(interaction.user.id, accountIndex);
			const userRedeemedCodes =
				await recordedRedeemCodes(database, String(uid));

			const unredeemedCodes = codes.filter(c => !userRedeemedCodes.includes(c.code));
			const redeemedCodes = codes.filter(c => userRedeemedCodes.includes(c.code));

			const descLines: string[] = [];
			if (unredeemedCodes.length > 0) {
				descLines.push(`**${tr("redeem_ListUnredeemed")}**`);
				descLines.push(...unredeemedCodes.map(c => `❌ \`${c.code}\``));
			}
			if (redeemedCodes.length > 0) {
				if (descLines.length > 0) descLines.push("");
				descLines.push(`**${tr("redeem_ListRedeemed")}**`);
				descLines.push(...redeemedCodes.map(c => `✅ ~~${c.code}~~`));
			}
			if (codes.length === 0) {
				descLines.push(tr("redeem_ListEmpty"));
			}

			interaction.editReply({
				embeds: [
					new EmbedBuilder()
						.setTimestamp()
						.setColor(getRandomColor() as any)
						.setTitle(tr("redeem_ListTitle"))
						.setFooter({ text: tr("redeem_ListFooter") })
						.setDescription(descLines.join("\n"))
				]
			});
		} else if (subcommand == "redeemall") {
			const accountIndex = parseInt(
				interaction.options.getString("account") || "0"
			);
			const targetUser =
				interaction.options.getUser("user") || interaction.user;

			if (targetUser && targetUser.id !== interaction.user.id && !interaction.memberPermissions?.has('Administrator')) {
				return failedReply(interaction, 'You can only perform this action for yourself.');
			}

			const uid = await getUserUid(targetUser.id, accountIndex);

			// Proactively refresh cookie_token_v2 before redeeming.
			// ltoken_v2 and cookie_token_v2 expire independently; a stale
			// cookie_token_v2 causes -1071 on every redemption attempt even when
			// the user just re-bound their account via the web login flow.
			// It runs while the code list and history load; redemption waits for it.
			const preAccount = await getLegacyAccountAtIndex(
				database,
				targetUser.id,
				accountIndex
			);
			if (!preAccount?.cookie) {
				return failedReply(interaction, tr("error_NoAccount"));
			}
			const refreshDone = autoRefreshCookie(
				targetUser.id,
				accountIndex,
				preAccount.cookie,
				"redeem"
			).then(
				() => {},
				e => {
					new Logger("Redeem").warn(
						`[用戶 ${targetUser.id}] [帳號 #${accountIndex}] 兌換前 cookie 刷新失敗（非致命）: ${(e as any).message}`
					);
				}
			);

			const [codes, userRedeemedCodes] = await Promise.all([
				codesPromise!,
				recordedRedeemCodes(database, String(uid))
			]);

			const noRedeemedCodes = codes.filter(
				code => !userRedeemedCodes.includes(code.code)
			);

			// 檢查是否需要更新Cookie（無論是否有未兌換的禮包碼）
			const lastCookieRefresh =
				(await database.get(`${uid}.lastCookieRefresh`)) || 0;
			const currentTime = Date.now();
			const oneDayInMs = 24 * 60 * 60 * 1000; // 24小时的毫秒数
			const shouldRefreshCookie =
				currentTime - lastCookieRefresh >= oneDayInMs;

			if (!noRedeemedCodes || noRedeemedCodes.length === 0) {
				// Cookie upkeep runs after the reply; nothing is redeemed here.
				inBackground("Cookie 刷新失敗", async () => {
				await refreshDone;
				try {
					// 如果距离上次刷新已经过了24小时，则刷新Cookie
					if (shouldRefreshCookie) {
						// 從數據庫獲取正確的 cookie 字符串
						const userAccount = await getLegacyAccountAtIndex(
							database,
							targetUser.id,
							accountIndex
						);
						const accountCookie = userAccount?.cookie;
						if (!accountCookie) throw new Error("Account not found");

						await updateCookie(
							targetUser.id,
							accountIndex,
							accountCookie,
							"redeem"
						);
						await database.set(
							`${uid}.lastCookieRefresh`,
							currentTime
						);
						new Logger("Redeem").success(
							`[用戶 ${targetUser.id}] [帳號 #${accountIndex}] 沒有未兌換的禮包碼，已刷新Cookie以防止過期`
						);
					}
				} catch (error: any) {
					new Logger("Redeem").error(
						`[用戶 ${targetUser.id}] [帳號 #${accountIndex}] Cookie 刷新失敗: ${error.message}`
					);
				}
				});

				return interaction.editReply({
					embeds: [
						new EmbedBuilder()
							.setColor(getRandomColor() as any)
							.setTitle(tr("redeem_NoCode"))
					]
				});
			}

			await refreshDone;
			const redeemAllAccount = await getLegacyAccountAtIndex(
				database,
				targetUser.id,
				accountIndex
			);
			const redeemAllCookie = redeemAllAccount?.cookie;
			if (!redeemAllCookie) {
				return failedReply(interaction, tr("error_NoAccount"));
			}

			// HoYoverse enforces a per-account cooldown between redemptions; the
			// pacer waits it out (and retries -2016) while the progress edit runs.
			const pacer = accountPacer(database, String(uid || ""));
			let progress: Promise<unknown> = Promise.resolve();
			for (let i = 0; i < noRedeemedCodes.length; i++) {
				const code = noRedeemedCodes[i]!;
				try {
					const embed = createProgressEmbed(noRedeemedCodes, i, tr);
					// Never rejects: a lost progress frame must not fail the code.
					progress = progress
						.then(() => interaction.editReply({ embeds: [embed] }))
						.catch(() => {});
					const [res] = await Promise.all([
						pacer.run(() =>
							redeemCodeDirect(uid || "", redeemAllCookie, code.code, locale)
						),
						progress
					]);
					const result = await handleRedeemResult(
						code.code,
						res,
						userRedeemedCodes,
						database,
						uid || "",
						tr
					);
					code.status = result.status;
					code.message = result.message;
				} catch (e) {
					code.status = "failed";
					code.message = (e as any).message;
					failedReply(interaction, (e as any).message);
				}
			}
			// The result card must not be overwritten by a late progress frame.
			await progress;

			// 最終結果顯示
			const results = {
				success: noRedeemedCodes.filter(c => c.status === "success"),
				already: noRedeemedCodes.filter(c => c.status === "already"),
				invalid: noRedeemedCodes.filter(c => c.status === "invalid"),
				failed: noRedeemedCodes.filter(c => c.status === "failed")
			};

			if (
				results.success.length +
					results.already.length +
					results.invalid.length +
					results.failed.length ===
				0
			) {
				return interaction.editReply({
					embeds: [
						new EmbedBuilder()
							.setColor(getRandomColor() as any)
							.setTitle(tr("redeem_NoCode"))
					]
				});
			}

			// 更新Cookie的邏輯：無論是否有成功兌換，都定期更新Cookie
			// (not awaited: the user does not wait for it)
			inBackground("更新 Cookie 失敗", async () => {
			try {
				if (results.success.length > 0 || shouldRefreshCookie) {
					// 從數據庫獲取正確的 cookie 字符串
					const userAccount = await getLegacyAccountAtIndex(
						database,
						targetUser.id,
						accountIndex
					);
					const accountCookie = userAccount?.cookie;
					if (!accountCookie) throw new Error("Account not found");

					await updateCookie(
						targetUser.id,
						accountIndex,
						accountCookie,
						"redeem"
					);
					await database.set(`${uid}.lastCookieRefresh`, currentTime);
					new Logger("Redeem").info(
						`使用者 ${targetUser.id} 的帳號 #${accountIndex} 成功兌換 ${results.success.length} 個禮包碼並更新 Cookie`
					);
				}
			} catch (e) {
				new Logger("Redeem").error(
					`使用者 ${targetUser.id} 的帳號 #${accountIndex} 更新 Cookie 失敗: ${(e as any).message}`
				);
			}
			});

			const manualCardCodes = noRedeemedCodes.map(code => {
					return {
						code: code.code,
						...(code.rewards?.trim()
							? { rewards: code.rewards.trim() }
							: {}),
						status: toRedeemCardStatus(code.status)
					};
				});

				await editRedeemResultCard(interaction, locale, {
					title: tr("redeem_ResultTitle"),
					uid: uid || "",
					...(redeemAllAccount.nickname
						? { nickname: redeemAllAccount.nickname }
						: {}),
					codes: manualCardCodes
				});
			} else if (subcommand == "redeem") {
			const code = interaction.options.getString("code");
			const accountIndex = parseInt(
				interaction.options.getString("account") || "0"
			);
			const targetUser =
				interaction.options.getUser("user") || interaction.user;

			if (targetUser && targetUser.id !== interaction.user.id && !interaction.memberPermissions?.has('Administrator')) {
				return failedReply(interaction, 'You can only perform this action for yourself.');
			}

			const uid = await getUserUid(targetUser.id, accountIndex);
			if (!uid) {
				return failedReply(interaction, tr("error_NoAccount"));
			}
			const userAccount = await getLegacyAccountAtIndex(
				database,
				targetUser.id,
				accountIndex
			);
			const accountCookie = userAccount?.cookie;
			if (!accountCookie) {
				return failedReply(interaction, tr("error_NoAccount"));
			}
			let userRedeemedCodes =
				await recordedRedeemCodes(database, String(uid));

			try {
					const res = await accountPacer(database, String(uid)).run(() =>
						redeemCodeDirect(uid, accountCookie, code || "", locale)
					);

					const result = await handleRedeemResult(
						code || "",
						res,
						userRedeemedCodes,
						database,
						uid,
						tr
					);

					// 成功兌換後維持原本的 Cookie 更新行為 (not awaited)
					if (result.status === "success") inBackground("更新 Cookie 失敗", async () => {
						try {
							const refreshedAccount =
								await getLegacyAccountAtIndex(
									database,
									targetUser.id,
									accountIndex
								);

							const refreshedCookie =
								refreshedAccount?.cookie;

							if (refreshedCookie) {
								await updateCookie(
									targetUser.id,
									accountIndex,
									refreshedCookie,
									"redeem"
								);

								new Logger("Redeem").info(
									`使用者 ${targetUser.id} 的帳號 #${accountIndex} 成功兌換禮包碼 ${code} 並更新 Cookie`
								);
							}
						} catch (e) {
							new Logger("Redeem").error(
								`使用者 ${targetUser.id} 的帳號 #${accountIndex} 更新 Cookie 失敗: ${(e as any).message}`
							);
						}
					});

					// 如果此兌換碼來自 codes API，順便帶入獎勵名稱與圖示
					let matchedCode: RedeemCode | undefined;

					try {
						const availableCodes = (await codesPromise!) as RedeemCode[];

						matchedCode = availableCodes.find(
							item => item.code === code
						);
					} catch {}

					await editRedeemResultCard(interaction, locale, {
						title: tr("redeem_ResultTitle"),
						uid,
						...(userAccount.nickname
							? { nickname: userAccount.nickname }
							: {}),
						codes: [
							{
								code: code || "",
								...(matchedCode?.rewards?.trim()
									? {
											rewards:
												matchedCode.rewards.trim()
										}
									: {}),
								status: toRedeemCardStatus(
									result.status
								)
							}
						]
					});
				} catch (e) {
					// 包含 Cookie 過期、風控或其他 API 錯誤，
					// 手動兌換也統一用結果圖片顯示。
					await editRedeemResultCard(interaction, locale, {
						title: tr("redeem_ResultTitle"),
						uid,
						...(userAccount.nickname
							? { nickname: userAccount.nickname }
							: {}),
						codes: [
							{
								code: code || "",
								detail:
									(e as any)?.message ||
									tr("redeem_Failed"),
								status: "failed"
							}
						]
					});
				}
			} else if (subcommand == "autoredeem") {
			const userAccount = await getLegacyAccounts(
				database,
				interaction.user.id
			);
			if (!userAccount.some(account => hasValidRedeemToken(account?.cookie || ""))) {
				return failedReply(interaction, tr("redeem_NoCookie"));
			}

			const enable = interaction.options.getString("enable");
			const tag = interaction.options.getString("tag") || false;

			if (enable == "on") {
				await database.set(`autoRedeem.${interaction.user.id}`, {
					channelId: interaction.channel?.id || "",
					tag: tag || false
				});

				return interaction.editReply({
					embeds: [
						new EmbedBuilder()
							.setColor("#A2CDB0")
							.setTitle(tr("autoRedeem_On"))
							.setDescription(
								tr("autoRedeem_Tag", {
									z:
										tag === "true"
											? "`" + tr("True") + "`"
											: "`" + tr("False") + "`"
								})
							)
							.setThumbnail(
								"https://media.discordapp.net/attachments/1057244827688910850/1120715314678730832/kuru.gif"
							)
					]
				});
			} else {
				await database.delete(`autoRedeem.${interaction.user.id}`);
				return interaction.editReply({
					embeds: [
						new EmbedBuilder()
					.setColor("#E76161")
						.setTitle(tr("autoRedeem_Off"))
						.setThumbnail(
							"https://media.discordapp.net/attachments/1057244827688910850/1120715314678730832/kuru.gif"
						)
					]
				});
			}
		}
	}
};

// 添加一個新的輔助函數來處理兌換結果
async function handleRedeemResult(
	code: string,
	res: any,
	userRedeemedCodes: string[],
	db: any,
	uid: string,
	tr: (key: string, params?: any) => string
): Promise<RedeemResult> {
	let status = "failed";
	let message = "";

	switch (classifyRedeem(res)) {
		case "success":
			status = "success";
			message = tr("redeem_Success");
			break;
		case "already":
			status = "already";
			message = tr("redeem_Already");
			break;
		case "invalid":
			status = "invalid";
			message = tr("redeem_Invalid");
			break;
		case "auth":
			throw new Error(tr("redeem_CookieTokenInvalid"));
		case "retry":
			throw new Error(tr("redeem_SystemBusy"));
		default:
			status = "failed";
			message = tr("redeem_Failed");
	}

	recordManualRedeem(db, String(uid), code, res);
	if ((status === "success" || status === "already") && !userRedeemedCodes.includes(code)) userRedeemedCodes.push(code);

	return { status, message };
}

// 添加一個新的輔助函數來生成進度嵌入
function createProgressEmbed(
	codes: RedeemCode[],
	currentIndex: number,
	tr: (key: string, params?: any) => string
): EmbedBuilder {
	const processedResults = codes
		.slice(0, currentIndex)
		.map(code => {
			const statusMap: { [key: string]: string } = {
				success: "✅",
				already: "ℹ️",
				invalid: "⚠️",
				failed: "❌",
				processing: "⏳"
			};
			const icon = statusMap[code.status || "processing"];
			return `${icon} ${code.code} (${code.message || tr("redeem_Processing")})`;
		})
		.join("\n");

	return new EmbedBuilder()
		.setColor(getRandomColor() as any)
		.setTitle(`${tr("redeem_Redeeming")} ${codes[currentIndex]?.code}`)
		.setDescription(
			tr("redeem_ProcessingDesc", {
				noRedeemedCodes: codes.length - currentIndex,
				seconds: Math.round(
					((codes.length - currentIndex) * REDEEM_COOLDOWN_MS) / 1000
				)
			}) +
				"\n\n" +
				(processedResults
					? `${tr("redeem_Processed")}:\n${processedResults}`
					: "")
		)
		.setThumbnail(
			"https://media.discordapp.net/attachments/1057244827688910850/1120715314678730832/kuru.gif"
		);
}

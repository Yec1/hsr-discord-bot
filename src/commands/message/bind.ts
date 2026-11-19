import { Message, EmbedBuilder } from "discord.js";
import { database } from "@/index.js";
import { HonkaiStarRail } from "@yeci226/hoyoapi";
import { getUserGameInfo } from "@/utilities/index.js";
import type { TranslationFunction } from "@/types/index.js";
import {
	getLegacyAccounts,
	upsertLegacyBinding
} from "@/utilities/accountStore.js";

interface Account {
	uid: string;
	cookie: string;
	nickname?: string | null;
}

export default {
	name: "bind",
	execute: async (message: Message, args: string[], tr: TranslationFunction) => {
		const uid = (args?.[0] || "").trim();
		const cookie = args.slice(1).join(" ").trim();

		if (!uid || !/^[0-9]{9,10}$/.test(uid)) {
			return message.reply({
				content: tr("message_BindInvalidUid")
			});
		}

		if (
			!cookie ||
			!cookie.includes("ltuid_v2=") ||
			!cookie.includes("ltoken_v2=")
		) {
			return message.reply({
				content: tr("message_BindInvalidCookie")
			});
		}

		try {
			// 驗證 Cookie 可用
			const hsr = new HonkaiStarRail({ cookie });
			await hsr.daily.info();

			// 取得暱稱等資訊（以顯示用途）
			let nickname = "";
			try {
				const info = await getUserGameInfo(cookie, 6, uid);
				nickname = info?.nickname || "";
			} catch {}

			const userId = message.author.id;
			const existedAccounts: Account[] = await getLegacyAccounts(
				database,
				userId
			);

			// 若已存在同 UID，則更新 Cookie 與暱稱
			const existingIndex = existedAccounts.findIndex(
				acc => acc.uid === uid
			);
			if (existingIndex !== -1 && existedAccounts[existingIndex]) {
				existedAccounts[existingIndex].cookie = cookie;
				if (nickname)
					existedAccounts[existingIndex].nickname = nickname;
				await upsertLegacyBinding(database, userId, {
					uid,
					cookie,
					...(nickname && { nickname })
				});
			} else {
				await upsertLegacyBinding(database, userId, {
					uid,
					cookie,
					...(nickname && { nickname })
				});
			}

			// 清除過期標記
			await database.delete(`${uid}.cookieExpired`);

			return message.reply({
				embeds: [
					new EmbedBuilder()
						.setColor("#F6F1F1")
						.setTitle(tr("message_BindSuccess"))
						.setDescription(
							`UID: \`${uid}\`${nickname ? `\n${tr("message_BindNickname", { nickname })}` : ""}`
						)
				]
			});
		} catch (error: any) {
			console.error("bind command error:", error);
			return message.reply({
				embeds: [
					new EmbedBuilder()
						.setColor("#E76161")
						.setTitle(tr("message_BindFailed"))
						.setDescription(
							`${tr("message_BindFailedDesc")}\n\n\`${error?.message || String(error)}\``
						)
				]
			});
		}
	}
};

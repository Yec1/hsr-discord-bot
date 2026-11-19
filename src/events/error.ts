import { client } from "@/index.js";
import { EmbedBuilder } from "discord.js";
import Logger from "@/utilities/core/logger.js";
import { loadConfig } from "@/utilities/core/config.js";
import { createWebhookClient } from "@/utilities/core/webhook.js";
const config = loadConfig();
const webhook = createWebhookClient(config.ERRWEBHOOK);

function buildErrorEmbed(label: string, error: Error | unknown): EmbedBuilder {
	const err = error instanceof Error ? error : new Error(String(error));
	const stack = err.stack ? `\`\`\`\n${err.stack.slice(0, 3800)}\n\`\`\`` : "（無 stack trace）";
	return new EmbedBuilder()
		.setTimestamp()
		.setTitle(`[${label}] ${err.message.slice(0, 200)}`)
		.setDescription(stack)
		.setColor(0xff0000);
}

const MIN_GAP_MS = 10_000;
const DEDUPE_MS = 10 * 60_000;
const MAX_PENDING = 50;
const MAX_RECENT = 500;

/**
 * At most one post per MIN_GAP_MS. Identical messages (same key) already
 * posted within DEDUPE_MS are only counted; the count rides on the next post
 * of that message as "×N". Waiting posts are bounded; overflow is counted and
 * mentioned in the footer of the next post.
 */
export function createWebhookLimiter(
	send: (embed: EmbedBuilder) => void,
	now: () => number = Date.now
) {
	const pending = new Map<string, { embed: EmbedBuilder; count: number }>();
	const recent = new Map<string, { at: number; count: number }>();
	let lastPost = -Infinity;
	let dropped = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const schedule = () => {
		if (timer || !pending.size) return;
		timer = setTimeout(flush, Math.max(0, lastPost + MIN_GAP_MS - now()));
		timer.unref?.();
	};
	const flush = () => {
		timer = undefined;
		const first = pending.entries().next();
		if (first.done) return;
		const [key, item] = first.value;
		pending.delete(key);
		const time = now();
		const prior = recent.get(key);
		const total = item.count + (prior?.count ?? 0);
		if (total > 1)
			item.embed.setTitle(
				`${(item.embed.data.title ?? "").slice(0, 240)} ×${total}`
			);
		if (dropped) {
			item.embed.setFooter({ text: `另有 ${dropped} 則因頻率限制被略過` });
			dropped = 0;
		}
		recent.delete(key);
		recent.set(key, { at: time, count: 0 });
		while (recent.size > MAX_RECENT)
			recent.delete(recent.keys().next().value as string);
		lastPost = time;
		send(item.embed);
		schedule();
	};
	return (key: string, embed: EmbedBuilder) => {
		const waiting = pending.get(key);
		if (waiting) {
			waiting.count++;
			return;
		}
		const seen = recent.get(key);
		if (seen && now() - seen.at < DEDUPE_MS) {
			seen.count++;
			return;
		}
		if (pending.size >= MAX_PENDING) {
			dropped++;
			return;
		}
		pending.set(key, { embed, count: 1 });
		schedule();
	};
}

const post = createWebhookLimiter(embed => {
	if (webhook) void webhook.send({ embeds: [embed] }).catch(console.error);
});
function sendErrorWebhook(key: string, embed: EmbedBuilder): void {
	if (webhook) post(key, embed);
}

client.on("error", (error: Error) => {
	if ((error as NodeJS.ErrnoException).code === "ERR_IPC_CHANNEL_CLOSED") return;
	if (error.message === "Channel closed") return;
	console.error(error);
	new Logger("系統").error(`錯誤訊息：${error.message}`);
	sendErrorWebhook(`client.error:${error.message.slice(0, 200)}`, buildErrorEmbed("client.error", error));
});

client.on("warn", (message: string) => {
	new Logger("系統").warn(`警告訊息：${message}`);
	sendErrorWebhook(
		`client.warn:${String(message).slice(0, 200)}`,
		new EmbedBuilder().setTimestamp().setTitle("[client.warn]").setDescription(message.slice(0, 4000)).setColor(0xffaa00)
	);
});

process.on("unhandledRejection", (error: Error) => {
	if ((error as NodeJS.ErrnoException).code === "ERR_IPC_CHANNEL_CLOSED") return;
	console.log(error);
	new Logger("系統").error(`錯誤訊息：${error instanceof Error ? error.stack ?? error.message : String(error)}`);
	sendErrorWebhook(`unhandledRejection:${String((error as Error)?.message ?? error).slice(0, 200)}`, buildErrorEmbed("unhandledRejection", error));
});

process.on("uncaughtException", (error) => {
	if ((error as NodeJS.ErrnoException).code === "ERR_IPC_CHANNEL_CLOSED") return;
	console.error(error);
});

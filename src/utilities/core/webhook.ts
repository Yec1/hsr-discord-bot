import { WebhookClient } from "discord.js";

// ponytail: optional monitoring hooks stay disabled when they are not configured.
export function createWebhookClient(url?: string): WebhookClient | null {
	const normalizedUrl = url?.trim();
	return normalizedUrl ? new WebhookClient({ url: normalizedUrl }) : null;
}

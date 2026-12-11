/**
 * Real discord.js interactions talking to a local stand-in for the Discord API that holds each
 * request for `delayMs(path)` before answering. discord.js's own REST queue (one request at a time per
 * route) runs for real, so a fire-and-forget edit still delays the next edit of the same message.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import {
	ChatInputCommandInteraction,
	Client,
	StringSelectMenuInteraction
} from "discord.js";

export interface SeenRequest {
	method: string;
	path: string;
	body: any;
	start: number;
	end: number;
}

export async function startFakeDiscord(delayMs: (path: string) => number) {
	const seen: SeenRequest[] = [];
	const server = http.createServer((req, res) => {
		let raw = "";
		req.on("data", chunk => (raw += chunk));
		req.on("end", () => {
			const start = Date.now();
			const path = (req.url ?? "").replace(/^\/api\/v10/, "").split("?")[0]!;
			setTimeout(() => {
				let body: any = null;
				try {
					body = raw ? JSON.parse(raw) : null;
				} catch {
					body = raw;
				}
				seen.push({ method: req.method ?? "", path, body, start, end: Date.now() });
				if (path.endsWith("/callback")) {
					res.writeHead(204);
					res.end();
					return;
				}
				res.writeHead(200, { "content-type": "application/json" });
				res.end(
					JSON.stringify({
						id: "1",
						channel_id: "2",
						content: "",
						embeds: [],
						components: [],
						attachments: [],
						author: { id: "9", username: "bot", discriminator: "0" },
						timestamp: new Date().toISOString(),
						type: 0,
						flags: 0
					})
				);
			}, delayMs(path));
		});
	});
	await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
	const port = (server.address() as AddressInfo).port;
	const client = new Client({
		intents: [],
		allowedMentions: { parse: ["users"], repliedUser: false },
		rest: { api: `http://127.0.0.1:${port}/api`, offset: 0, timeout: 10_000 }
	});
	client.rest.setToken("bench");
	let next = 1000;
	const base = () => {
		next += 1;
		return {
			// snowflake whose timestamp is "now", as Discord's would be
			id: String((BigInt(Date.now() - 1420070400000) << 22n) + BigInt(next)),
			application_id: "200",
			token: `tok${next}`,
			channel_id: "2",
			locale: "zh-TW",
			version: 1,
			app_permissions: "0",
			entitlements: [],
			authorizing_integration_owners: {},
			context: 0,
			user: { id: "300", username: "user", discriminator: "0", avatar: null }
		};
	};
	return {
		seen,
		slash: () =>
			new (ChatInputCommandInteraction as any)(client, {
				...base(),
				type: 2,
				data: { id: "400", name: "leaderboard", type: 1 }
			}) as ChatInputCommandInteraction,
		select: (value: string) =>
			new (StringSelectMenuInteraction as any)(client, {
				...base(),
				type: 3,
				message: {
					id: "1",
					channel_id: "2",
					content: "",
					embeds: [],
					components: [],
					attachments: [],
					author: { id: "9", username: "bot", discriminator: "0" },
					timestamp: new Date().toISOString(),
					type: 0,
					flags: 0
				},
				data: { custom_id: "leaderboard-0", component_type: 3, values: [value] }
			}) as StringSelectMenuInteraction,
		close: async () => {
			client.rest.clearHashSweeper?.();
			client.rest.clearHandlerSweeper?.();
			await new Promise<void>(resolve => server.close(() => resolve()));
		}
	};
}

/** What the user ends up seeing: the message body of the last request that set it. */
export function finalMessage(seen: SeenRequest[]) {
	const last = seen[seen.length - 1]!;
	const body = last.path.endsWith("/callback") ? last.body.data : last.body;
	return {
		content: body?.content ?? undefined,
		flags: body?.flags || undefined,
		embeds: body?.embeds ?? [],
		components: body?.components ?? []
	};
}

export function translator(key: string, params?: Record<string, unknown>) {
	return params ? `${key}${JSON.stringify(params)}` : key;
}

/** A small LeaderBoard in the stored shape, for tests and when no real copy is supplied. */
export function syntheticLeaderboard(characters: Record<string, { name: string }>) {
	const ids = Object.keys(characters).slice(0, 40);
	const board: Record<string, any> = {};
	ids.forEach((id, n) => {
		board[id] = {
			id,
			icon: `icon/character/${id}.png`,
			element: { id: ["Fire", "Ice", "Wind", "Quantum"][n % 4], color: "#F84F36" },
			score: Array.from({ length: n % 3 === 0 ? 1 : 10 }, (_, k) => ({
				uid: String(800000000 + n * 10 + k),
				nickname: `player${n}-${k}`,
				avatar: k % 2 ? `icon/avatar/${id}.png` : "https://example.invalid/a.png",
				score: 400 - k * 3.1,
				lastUpdated: 1795004720976,
				characterLevel: 80,
				characterRank: 6
			})),
			lastUpdated: 1795004720976,
			stats: {}
		};
	});
	board["9999"] = { id: "9999", icon: "", element: { color: "" }, score: [], stats: {} };
	return board;
}

import { EventEmitter } from "node:events";

jest.mock("@/index.js", () => ({ client: new EventEmitter() }));
jest.mock("@/utilities/core/logger.js", () => ({ __esModule: true, default: class { info = jest.fn(); error = jest.fn(); warn = jest.fn(); } }));
jest.mock("@/utilities/core/config.js", () => ({ loadConfig: () => ({ ERRWEBHOOK: "" }) }));
jest.mock("@/utilities/core/webhook.js", () => ({ createWebhookClient: () => null }));

import { EmbedBuilder } from "discord.js";
import { createWebhookLimiter } from "@/events/error.js";

const embed = (title: string) => new EmbedBuilder().setTitle(title);

describe("error webhook limiter", () => {
	beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(1_000_000); });
	afterEach(() => jest.useRealTimers());

	test("at most one post per 10s, distinct messages queue in order", () => {
		const sent: string[] = [];
		const post = createWebhookLimiter(e => sent.push(e.data.title!));
		post("a", embed("A")); post("b", embed("B")); post("c", embed("C"));
		jest.advanceTimersByTime(0);
		expect(sent).toEqual(["A"]);
		jest.advanceTimersByTime(9_999);
		expect(sent).toEqual(["A"]);
		jest.advanceTimersByTime(1);
		expect(sent).toEqual(["A", "B"]);
		jest.advanceTimersByTime(10_000);
		expect(sent).toEqual(["A", "B", "C"]);
	});

	test("identical messages inside 10 minutes are folded into one post with ×N", () => {
		const sent: string[] = [];
		const post = createWebhookLimiter(e => sent.push(e.data.title!));
		post("x", embed("X"));
		jest.advanceTimersByTime(1);
		post("x", embed("X")); post("x", embed("X")); // suppressed: already posted within 10 min
		jest.advanceTimersByTime(60_000);
		expect(sent).toEqual(["X"]);
		jest.advanceTimersByTime(10 * 60_000);
		post("x", embed("X")); // window over: posts again carrying the 2 suppressed
		jest.advanceTimersByTime(10_000);
		expect(sent).toEqual(["X", "X ×3"]);
	});

	test("duplicates still waiting in the queue are counted, not queued twice", () => {
		const sent: string[] = [];
		const post = createWebhookLimiter(e => sent.push(e.data.title!));
		post("a", embed("A")); post("b", embed("B")); post("b", embed("B")); post("b", embed("B"));
		jest.advanceTimersByTime(20_000);
		expect(sent).toEqual(["A", "B ×3"]);
	});

	test("pending queue is bounded and the overflow is reported on the next post", () => {
		const sent: EmbedBuilder[] = [];
		const post = createWebhookLimiter(e => sent.push(e));
		for (let i = 0; i < 80; i++) post(`k${i}`, embed(`E${i}`));
		jest.advanceTimersByTime(60 * 10_000);
		expect(sent.length).toBe(50);
		expect(sent[0]!.data.footer?.text).toContain("30");
	});
});

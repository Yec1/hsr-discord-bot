import { readFileSync } from "node:fs";
import { SimulatorStore } from "../src/utilities/hsr/simulator/store";
import { defaultRules } from "../src/utilities/hsr/simulator/engine";
import type { SimCatalog } from "../src/utilities/hsr/simulator/types";

jest.mock("../src/utilities/hsr/simulator/update", () => ({
	getCatalog: () => catalog
}));
jest.mock("../src/utilities/hsr/simulator/store", () => ({
	...jest.requireActual("../src/utilities/hsr/simulator/store"),
	simulatorStore: () => store
}));
jest.mock("../src/utilities/canvas/simulatorCard", () => ({
	renderSimulatorCard: jest.fn(async () => Buffer.from("result"))
}));

import {
	executeSimulator,
	handleSimulatorInteraction,
	simulatorAutocomplete
} from "../src/utilities/hsr/simulator/discord";
import { renderSimulatorCard } from "../src/utilities/canvas/simulatorCard";

const catalog: SimCatalog = JSON.parse(
	readFileSync("src/assets/data/simulator/catalog.json", "utf8")
);
let store: SimulatorStore;
const character = catalog.banners.find(
	b => b.version === "4.6" && b.up5.includes("1503")
)!;
const cone = catalog.banners.find(
	b => b.version === "4.6" && b.up5.includes("23058")
)!;

function interaction(options: Record<string, string | boolean> = {}) {
	const value = {
		id: "request",
		user: { id: "user" },
		options: {
			getString: (name: string) => options[name] ?? null,
			getBoolean: (name: string) => options[name] ?? null
		},
		deferred: false,
		replied: false,
		deferReply: jest.fn(async () => {
			value.deferred = true;
		}),
		deferUpdate: jest.fn(async () => {
			value.deferred = true;
		}),
		editReply: jest.fn(async (_payload: any) => undefined),
		message: { edit: jest.fn(async (_payload: any) => undefined) },
		followUp: jest.fn(async () => undefined),
		reply: jest.fn(async () => undefined),
		isButton: () => true,
		isStringSelectMenu: () => false,
		isModalSubmit: () => false
	};
	return value;
}
function component(
	action: "again" | "replay",
	resultId: string,
	id: string,
	count: 1 | 10 = 1
) {
	return Object.assign(interaction(), {
		id,
		customId: `sim2:${action}:${count}:user:${resultId}:tw`
	});
}
function finalPayload(value: ReturnType<typeof interaction>) {
	return value.editReply.mock.calls.at(-1)![0];
}
function buttons(payload: any) {
	return payload.components[0].toJSON().components;
}

beforeEach(() => {
	jest.useFakeTimers().setSystemTime(new Date("2026-09-27T12:00:00+08:00"));
	jest.spyOn(Math, "random").mockReturnValue(0.9);
	store = new SimulatorStore(
		":memory:",
		"/nonexistent/simulator-legacy.sqlite"
	);
});
afterEach(() => {
	store.close();
	jest.restoreAllMocks();
	jest.useRealTimers();
});

test.each([
	[character, "19/90", "4.6 限定角色 真珠"],
	[cone, "19/80", "4.6 限定光錐 邂逅於下一個花季"]
])(
	"future banner result has only the title, repeat controls and a disabled pity counter (%s)",
	async (banner, counter, title) => {
		store.settings(
			"user",
			banner.kind,
			defaultRules(banner.kind),
			18,
			true
		);
		const value = interaction({
			banner: banner.id,
			mode: "custom",
			time: "one",
			animation: false
		});
		await executeSimulator(value as any, "tw");
		const payload = finalPayload(value);
		expect(payload.content).toBe(title);
		expect(buttons(payload)).toHaveLength(3);
		expect(buttons(payload).at(-1)).toMatchObject({
			label: counter,
			disabled: true
		});
		expect(
			buttons(payload).some((b: any) => b.custom_id.includes(":replay:"))
		).toBe(false);
		expect(store.getResult("request", "user")?.state.guarantee5).toBe(true);
	}
);

test("the saved counter uses the custom hard pity at draw time", async () => {
	store.settings(
		"user",
		character.kind,
		{ ...defaultRules("character"), soft5: 20, hard5: 30 },
		18,
		false
	);
	const value = interaction({
		banner: character.id,
		mode: "custom",
		time: "one",
		animation: false
	});
	await executeSimulator(value as any, "tw");
	expect(buttons(finalPayload(value)).at(-1).label).toBe("19/30");
	store.settings("user", character.kind, defaultRules("character"), 0, false);
	expect(store.getResult("request", "user")?.hardPity).toBe(30);
});

test.each(["4.6", " 4.6 "])(
	"autocomplete finds ready previews for query %s and excludes missing artwork",
	async query => {
		const respond = jest.fn();
		await simulatorAutocomplete(
			{ options: { getFocused: () => query }, respond } as any,
			"tw"
		);
		const ids = respond.mock.calls[0]![0].map(
			(choice: any) => choice.value
		);
		expect(ids).toContain(character.id);
		expect(ids).toContain(cone.id);
		expect(ids).not.toContain(
			catalog.banners.find(
				b => b.version === "4.6" && b.up5.includes("23055")
			)!.id
		);
	}
);

test("opening the banner options surfaces the newest ready version first", async () => {
	const respond = jest.fn();
	await simulatorAutocomplete(
		{ options: { getFocused: () => "" }, respond } as any,
		"tw"
	);
	const choices = respond.mock.calls[0]![0];
	expect(choices.length).toBeLessThanOrEqual(25);
	expect(choices[0].name).toMatch(/^4\.6 /);
	const ids = choices.slice(0, 6).map((choice: any) => choice.value);
	expect(ids).toContain(character.id);
	expect(ids).toContain(cone.id);
	expect(choices.some((choice: any) => choice.name.startsWith("4.5 "))).toBe(
		true
	);
});

test("default selection stays on the active banner instead of a future preview", async () => {
	const value = interaction({ time: "one", animation: false });
	await executeSimulator(value as any, "tw");
	const saved = store.getResult("request", "user")!;
	expect(saved.banner.version).toBe("4.5");
	expect(saved.banner.start).toBeLessThanOrEqual(Date.now());
});

test.each([1, 10] as const)(
	"repeat %s plays an image-only animation before showing the saved result",
	async count => {
		const first = interaction({
			banner: character.id,
			time: "one",
			animation: false
		});
		await executeSimulator(first as any, "tw");
		const next = component("again", "request", "next", count);
		const running = handleSimulatorInteraction(next as any);
		await jest.advanceTimersByTimeAsync(0);
		expect(next.message.edit).toHaveBeenCalledWith({ components: [] });
		expect(next.message.edit.mock.invocationCallOrder[0]).toBeLessThan(
			next.editReply.mock.invocationCallOrder[0]!
		);
		expect(next.deferReply).toHaveBeenCalledTimes(1);
		const animation = next.editReply.mock.calls[0]![0];
		expect(animation.content).toBeNull();
		expect(animation.embeds[0].toJSON()).toEqual({
			image: { url: expect.stringContaining(".gif") }
		});
		expect(buttons(animation)[0].label).toBe("跳過動畫");
		expect(next.editReply).toHaveBeenCalledTimes(1);
		await jest.advanceTimersByTimeAsync(6500);
		await running;
		expect(finalPayload(next).files).toHaveLength(1);
		expect(store.getResult("next", "user")?.pulls).toHaveLength(count);
		expect(store.getUser("user").standard.pools.character?.total).toBe(
			count + 1
		);
	}
);

test("skipped results can continue immediately and old timers cannot restore their buttons", async () => {
	const first = interaction({ banner: character.id, time: "one" });
	const firstRunning = executeSimulator(first as any, "tw");
	await jest.advanceTimersByTimeAsync(0);
	await handleSimulatorInteraction(
		component("replay", "request", "skip-first") as any
	);
	const next = component("again", "request", "next", 10);
	const nextRunning = handleSimulatorInteraction(next as any);
	await jest.advanceTimersByTimeAsync(0);
	const skipNext = component("replay", "next", "skip-next");
	await handleSimulatorInteraction(skipNext as any);
	expect(buttons(finalPayload(skipNext))).toHaveLength(3);
	const third = component("again", "next", "third");
	const thirdRunning = handleSimulatorInteraction(third as any);
	await jest.advanceTimersByTimeAsync(0);
	expect(store.getUser("user").standard.pools.character?.total).toBe(12);
	expect(next.reply).not.toHaveBeenCalled();
	expect(third.reply).not.toHaveBeenCalled();
	await jest.advanceTimersByTimeAsync(6500);
	await Promise.all([firstRunning, nextRunning, thirdRunning]);
	expect(finalPayload(first).components).toEqual([]);
	expect(finalPayload(next).components).toEqual([]);
	expect(buttons(finalPayload(third))).toHaveLength(3);
});

test("racing clicks on the same result settle once without a busy reply", async () => {
	await executeSimulator(
		interaction({
			banner: character.id,
			time: "one",
			animation: false
		}) as any,
		"tw"
	);
	const one = component("again", "request", "one");
	const ten = component("again", "request", "ten", 10);
	const running = Promise.all([
		handleSimulatorInteraction(one as any),
		handleSimulatorInteraction(ten as any)
	]);
	await jest.advanceTimersByTimeAsync(0);
	expect(store.getUser("user").standard.pools.character?.total).toBe(2);
	expect(store.getResult("one", "user")?.pulls).toHaveLength(1);
	expect(store.getResult("ten", "user")).toBeNull();
	expect(ten.deferUpdate).toHaveBeenCalledTimes(1);
	expect(ten.deferReply).not.toHaveBeenCalled();
	expect(ten.reply).not.toHaveBeenCalled();
	expect(ten.followUp).not.toHaveBeenCalled();
	await jest.advanceTimersByTimeAsync(6500);
	await running;
});

test("initial draws also play the animation without descriptive text", async () => {
	const value = interaction({ banner: character.id, time: "one" });
	const running = executeSimulator(value as any, "tw");
	await jest.advanceTimersByTimeAsync(0);
	expect(
		value.editReply.mock.calls[0]![0].embeds[0].toJSON().description
	).toBeUndefined();
	await jest.advanceTimersByTimeAsync(6500);
	await running;
	expect(finalPayload(value).files).toHaveLength(1);
});

test("an animated draw shows the image rendered during the animation instead of rendering it again", async () => {
	const value = interaction({ banner: character.id, time: "one" });
	const running = executeSimulator(value as any, "tw");
	await jest.advanceTimersByTimeAsync(0);
	expect(renderSimulatorCard).toHaveBeenCalledTimes(1);
	await jest.advanceTimersByTimeAsync(6500);
	await running;
	expect(renderSimulatorCard).toHaveBeenCalledTimes(1);
	expect(finalPayload(value).files).toHaveLength(1);
});

test("an animated draw whose pre-render failed renders again for the result", async () => {
	jest.spyOn(console, "error").mockImplementation(() => {});
	jest.mocked(renderSimulatorCard).mockRejectedValueOnce(
		new Error("render failure")
	);
	const value = interaction({ banner: character.id, time: "one" });
	const running = executeSimulator(value as any, "tw");
	await jest.advanceTimersByTimeAsync(6500);
	await running;
	expect(renderSimulatorCard).toHaveBeenCalledTimes(2);
	expect(finalPayload(value).files).toHaveLength(1);
});

test("render failures preserve text results and the disabled counter without a replay button", async () => {
	jest.spyOn(console, "error").mockImplementation(() => {});
	jest.mocked(renderSimulatorCard).mockRejectedValueOnce(
		new Error("render failure")
	);
	const value = interaction({
		banner: character.id,
		time: "one",
		animation: false
	});
	await executeSimulator(value as any, "tw");
	const payload = finalPayload(value);
	expect(payload.content).toContain("4.6 限定角色 真珠\n");
	expect(payload.content).toContain("1. ★★★");
	expect(buttons(payload).at(-1)).toMatchObject({
		label: "1/90",
		disabled: true
	});
	expect(
		buttons(payload).some((b: any) => b.custom_id.includes(":replay:"))
	).toBe(false);
});

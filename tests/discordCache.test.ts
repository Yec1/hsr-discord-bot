import {
	ChannelManager,
	GuildChannelManager,
	GuildEmojiManager,
	GuildManager,
	GuildMemberManager,
	LimitedCollection,
	MessageManager,
	PermissionOverwriteManager,
	RoleManager,
	ThreadManager,
	UserManager
} from "discord.js";
import {
	NEVER_READ_CACHES,
	createMakeCache
} from "../src/utilities/core/discordCache";

describe("discord.js cache factory", () => {
	const makeCache: any = createMakeCache();
	const holds = {} as any;

	it("gives every never-read manager one shared cache that stores nothing", () => {
		const a = makeCache(MessageManager, holds, MessageManager);
		const b = makeCache(ThreadManager, holds, ThreadManager);
		const c = makeCache(GuildEmojiManager, holds, GuildEmojiManager);
		expect(a).toBe(b);
		expect(b).toBe(c);
		expect(a).toBeInstanceOf(LimitedCollection);
		a.set("1", {});
		expect(a.size).toBe(0);
		expect(NEVER_READ_CACHES).toContain("ThreadManager");
	});

	it("keeps the caches permission checks and channel lookups read", () => {
		for (const manager of [
			GuildManager,
			ChannelManager,
			GuildChannelManager,
			RoleManager,
			PermissionOverwriteManager
		]) {
			const cache = makeCache(manager, holds, manager);
			const other = makeCache(manager, holds, manager);
			expect(cache).not.toBe(other);
			cache.set("1", {});
			expect(cache.size).toBe(1);
		}
	});

	it("keeps only the bot's own user and member", () => {
		const client = { user: { id: "bot" } };
		for (const manager of [UserManager, GuildMemberManager]) {
			const cache = makeCache(manager, holds, manager);
			cache.set("someone", { id: "someone", client });
			cache.set("bot", { id: "bot", client });
			expect([...cache.keys()]).toEqual(["bot"]);
		}
	});
});

import { LimitedCollection, Options, type CacheFactory } from "discord.js";

/**
 * Caches the bot never reads. discord.js gives every guild and channel its own manager for each
 * of these, and each manager its own Map even when it stays empty (~200 bytes; ~30 per guild).
 * At ~24k guilds that is about a quarter of the guild cache (measured: 16.7 → 12.5 KB per
 * guild in a lean model, 28.3 → 22.0 KB in a heavy one). A LimitedCollection with maxSize 0
 * never stores anything, so all of them share one instead.
 *
 * Kept as before, because permission checks and channel lookups read them and discord.js does
 * not support limiting them: GuildManager, ChannelManager, GuildChannelManager, RoleManager,
 * PermissionOverwriteManager. Threads stay in the channel caches; only each parent channel's
 * own thread list (`channel.threads.cache`) is dropped.
 */
export const NEVER_READ_CACHES = [
	// already 0 before
	"MessageManager",
	"ReactionManager",
	"GuildEmojiManager",
	"GuildStickerManager",
	"PresenceManager",
	"VoiceStateManager",
	"ThreadMemberManager",
	// limited since the memory round
	"ThreadManager",
	"GuildScheduledEventManager",
	"AutoModerationRuleManager",
	"GuildBanManager",
	"GuildInviteManager",
	"StageInstanceManager",
	"GuildSoundboardSoundManager",
	"ReactionUserManager",
	"GuildApplicationCommandManager"
] as const;

export function createMakeCache(): CacheFactory {
	const settings: Record<string, unknown> = {
		...Options.DefaultMakeCacheSettings
	};
	for (const name of NEVER_READ_CACHES) settings[name] = 0;
	// Only the bot's own user and member are kept (guild.members.me for permission checks).
	settings.UserManager = {
		maxSize: 0,
		keepOverLimit: (u: any) => u.id === u.client.user?.id
	};
	settings.GuildMemberManager = {
		maxSize: 0,
		keepOverLimit: (m: any) => m.id === m.client.user?.id
	};
	const limited = Options.cacheWithLimits(settings as any);
	const empty = new LimitedCollection<any, any>({ maxSize: 0 });
	const shared = new Set<string>(NEVER_READ_CACHES);
	return ((managerType: any, holds: any, manager: any) =>
		shared.has(managerType.name)
			? empty
			: limited(managerType, holds, manager)) as CacheFactory;
}

export interface InteractionPreflight {
	/** Defer before any locale/database work that may exceed Discord's ACK window. */
	deferBeforeLocale: boolean;
	/** Use Discord's locale fallback instead of awaiting the stored locale first. */
	skipLocaleLookup: boolean;
	/** Skip the pending-login drain when the command must make its initial reply/modal immediately. */
	skipPendingLoginDrain: boolean;
}

type CommandInteractionLike = {
	commandName?: string;
	options?: {
		getString?: (name: string) => string | null;
	};
};

const ACCOUNT_INITIAL_RESPONSE_OPTIONS = new Set([
	"HowToSetUpAccount",
	"BindAccountByWebLogin",
	"BindAccountByCookie",
]);

/**
 * Decide which command preflight work is safe before the first Discord ACK.
 *
 * `/account` has three paths that call `reply()` or `showModal()` directly.
 * They cannot be deferred, and must not spend their three-second response
 * window on locale/database reads or the pending-login Supabase drain.
 * View/edit/delete paths can be deferred safely before that work.
 */
export function getInteractionPreflight(
	interaction: CommandInteractionLike,
): InteractionPreflight {
	const commandName = interaction.commandName ?? "";
	const accountOption =
		interaction.options && typeof interaction.options.getString === "function"
			? interaction.options.getString("options")
			: null;
	const isImmediateAccountPath =
		commandName === "account" &&
		ACCOUNT_INITIAL_RESPONSE_OPTIONS.has(accountOption ?? "");

	return {
		deferBeforeLocale: commandName === "account" && !isImmediateAccountPath,
		skipLocaleLookup: isImmediateAccountPath,
		skipPendingLoginDrain: isImmediateAccountPath,
	};
}

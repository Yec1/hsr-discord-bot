import {
	getCharacter,
	restoreCharacterValidity,
	type DbAdapter
} from "@/utilities/accountStore.js";
import {
	getDailyAuthAccountKey,
	markLegacyInvalidProbeCompleted
} from "@/utilities/core/dailyAuthState.js";
import { migrateLegacyRedeemCookieState } from "@/utilities/core/redeemCookieState.js";

/** Preserve legacy redeem evidence, then recover general validity after daily API success. */
export async function recoverScheduledDailyValidity(
	db: DbAdapter,
	userId: string,
	uid: string,
	options: { markLegacyProbeDone?: boolean } = {}
): Promise<void> {
	await migrateLegacyRedeemCookieState(db, uid);
	await restoreCharacterValidity(db, userId, uid);
	if (options.markLegacyProbeDone) {
		const binding = await getCharacter(db, userId, uid);
		const accountKey = binding
			? binding.hoyolab.ltuid_v2
			: getDailyAuthAccountKey("", uid);
		await markLegacyInvalidProbeCompleted(db, userId, accountKey);
	}
}

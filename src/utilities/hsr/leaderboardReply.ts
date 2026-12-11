/**
 * /leaderboard builds its whole answer from local data in a few milliseconds, so it can answer an
 * interaction with one request instead of acknowledging first (defer) and editing afterwards; every
 * Discord request costs a full round trip and requests to the same message run one after another.
 *
 * If the work is still running close to Discord's 3 s acknowledgement limit (cold start with no local
 * character file, a locked database), acknowledge first so the interaction token stays valid and the
 * caller edits the reply as before.
 */
export async function acknowledgeIfSlow(
	interaction: { createdTimestamp: number },
	work: Promise<unknown>,
	acknowledge: () => Promise<unknown>,
	maxWaitMs = 800
): Promise<boolean> {
	// the login drain before execute() may already have used up to 1 s of the 3 s
	const sinceCreated = Date.now() - interaction.createdTimestamp;
	const waitMs = Math.max(250, Math.min(maxWaitMs, 2000 - sinceCreated));
	let timer: ReturnType<typeof setTimeout> | undefined;
	const slow = await Promise.race([
		work.then(
			() => false,
			() => false
		),
		new Promise<boolean>(resolve => {
			timer = setTimeout(() => resolve(true), waitMs);
		})
	]);
	clearTimeout(timer);
	if (slow) await acknowledge();
	return slow;
}

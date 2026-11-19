import type {
	ModeState,
	PoolKind,
	PoolState,
	SimBanner,
	SimCatalog,
	SimMode,
	SimPull,
	SimRules,
	SimUser
} from "./types.js";

export const emptyPool = (): PoolState => ({
	pity5: 0,
	pity4: 0,
	guarantee5: false,
	guarantee4: false,
	total: 0,
	fiveCount: 0
});
const emptyMode = (): ModeState => ({ pools: {}, inventory: {}, settings: {} });
export const emptyUser = (): SimUser => ({
	schema: 2,
	standard: emptyMode(),
	custom: emptyMode()
});

export function defaultRules(kind: PoolKind): SimRules {
	const cone = kind === "lightcone" || kind === "collab-lightcone";
	return {
		base5: cone ? 0.008 : 0.006,
		soft5: cone ? 63 : 74,
		hard5: cone ? 80 : 90,
		base4: cone ? 0.066 : 0.051,
		up5: cone ? 0.75 : 0.5,
		up4: cone ? 0.75 : 0.5
	};
}

export function validateRules(rules: SimRules): void {
	if (
		![rules.base5, rules.base4, rules.up5, rules.up4].every(
			n => Number.isFinite(n) && n >= 0 && n <= 1
		) ||
		rules.base5 + rules.base4 > 1 ||
		!Number.isInteger(rules.soft5) ||
		!Number.isInteger(rules.hard5) ||
		rules.soft5 < 1 ||
		rules.hard5 < rules.soft5 ||
		rules.hard5 > 10000
	) {
		throw new Error("Invalid rates / pity limits");
	}
}

/** Estimated soft-pity curve, not an assertion about the game's private RNG. */
export function fiveChance(pity: number, rules: SimRules): number {
	const pull = pity + 1;
	if (pull >= rules.hard5) return 1;
	if (pull < rules.soft5) return rules.base5;
	return Math.min(
		1,
		rules.base5 +
			((1 - rules.base5) * (pull - rules.soft5 + 1)) /
				(rules.hard5 - rules.soft5 + 1)
	);
}

export function simulate(
	catalog: SimCatalog,
	banner: SimBanner,
	user: SimUser,
	mode: SimMode,
	count: 1 | 10,
	random: () => number = Math.random,
	target?: string
): { user: SimUser; pulls: SimPull[]; state: PoolState } {
	if (banner.rules !== "v1") throw new Error("Unsupported banner rules");
	if (banner.selectable && (!target || !banner.up5.includes(target)))
		throw new Error("Select an UP target");
	const next: SimUser = structuredClone(user);
	const data = next[mode];
	const state = (data.pools[banner.group] ??= emptyPool());
	const rules =
		mode === "custom"
			? (data.settings[banner.kind] ?? defaultRules(banner.kind))
			: defaultRules(banner.kind);
	validateRules(rules);
	if (
		banner.kind === "beginner" &&
		(count !== 10 || state.total + count > 50)
	)
		throw new Error("Departure Warp allows five ten-pulls only");
	const rng = () => {
		const n = random();
		if (!Number.isFinite(n) || n < 0 || n >= 1)
			throw new Error("Invalid random value");
		return n;
	};
	const pick = (ids: string[], splitTypes = false): string => {
		let pool = ids;
		if (splitTypes) {
			const chars = ids.filter(
				id => catalog.items[id]?.kind === "character"
			);
			const cones = ids.filter(
				id => catalog.items[id]?.kind === "lightcone"
			);
			if (chars.length && cones.length)
				pool = rng() < 0.5 ? chars : cones;
		}
		const id = pool[Math.floor(rng() * pool.length)];
		if (!id || !catalog.items[id])
			throw new Error("Incomplete banner pool");
		return id;
	};
	const pulls: SimPull[] = [];
	for (let i = 0; i < count; i++) {
		const chance5 =
			banner.kind === "beginner"
				? state.total === 49 && state.fiveCount === 0
					? 1
					: rules.base5
				: fiveChance(state.pity5, rules);
		const roll = rng();
		const rarity =
			roll < chance5
				? 5
				: state.pity4 >= 9 || roll < Math.min(1, chance5 + rules.base4)
					? 4
					: 3;
		state.pity5++;
		state.pity4++;
		state.total++;
		const pity = rarity === 5 ? state.pity5 : state.pity4;
		let id: string;
		let up = false;
		if (rarity === 5 || rarity === 4) {
			const featured =
				rarity === 5
					? banner.selectable
						? [target!]
						: banner.up5
					: banner.up4;
			let pool = rarity === 5 ? banner.pool5 : banner.pool4;
			if (rarity === 5 && banner.nonUpChoices && data.nonUp) {
				// A selection for a newer patch must never leak into an older pool.
				if (
					data.nonUp.length === 7 &&
					data.nonUp.every(id => banner.nonUpChoices!.includes(id))
				)
					pool = data.nonUp;
			}
			const guaranteed =
				rarity === 5 ? state.guarantee5 : state.guarantee4;
			up =
				featured.length > 0 &&
				(guaranteed || rng() < (rarity === 5 ? rules.up5 : rules.up4));
			id = pick(
				up ? featured : pool.filter(value => !featured.includes(value)),
				!up
			);
			if (rarity === 5) {
				state.pity5 = 0;
				state.fiveCount++;
				state.guarantee5 = featured.length > 0 && !up;
			} else {
				state.pity4 = 0;
				state.guarantee4 = featured.length > 0 && !up;
			}
		} else id = pick(banner.pool3);
		const item = catalog.items[id]!;
		const owned = (data.inventory[id] ?? 0) + 1;
		data.inventory[id] = owned;
		const character = item.kind === "character";
		const starlight =
			rarity === 3
				? 0
				: !character
					? rarity === 5
						? 40
						: 8
					: owned === 1
						? 0
						: rarity === 5
							? owned <= 7
								? 40
								: 100
							: owned <= 7
								? 8
								: 20;
		pulls.push({
			item,
			new: owned === 1,
			owned,
			up,
			pity,
			starlight,
			eidolon: character && owned > 1 && owned <= 7
		});
	}
	return { user: next, pulls, state: { ...state } };
}

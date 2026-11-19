export type SimLocale = "tw" | "cn" | "en";
export type SimMode = "standard" | "custom";
export type PoolKind =
	| "character"
	| "lightcone"
	| "standard"
	| "beginner"
	| "collab-character"
	| "collab-lightcone";
export interface SimItem {
	id: string;
	slug: string;
	names: Record<SimLocale, string>;
	kind: "character" | "lightcone";
	rarity: 3 | 4 | 5;
	path: string;
	element: string;
	portrait: string;
	icon: string;
	/** Official calendar close-up and wiki entry, used before community assets arrive. */
	preview?: string;
	wikiId?: string;
	artworkPending?: boolean;
	crop?: { x: number; y: number };
}
export interface SimBanner {
	id: string;
	version: string;
	phase: number;
	kind: PoolKind;
	/** Only banners with the same group share pity. */
	group: string;
	up5: string[];
	up4: string[];
	pool5: string[];
	pool4: string[];
	pool3: string[];
	start: number | null;
	end: number | null;
	source: string;
	rules: "v1";
	/** Multi-target selection is explicit; selected target wins the UP check. */
	selectable?: boolean;
	nonUpChoices?: string[];
	/** Ordinary banners inherit this version's roster until a newer roster is available. */
	inheritedFrom?: string;
}
export interface SimCatalog {
	schema: 2;
	updatedAt: number;
	items: Record<string, SimItem>;
	banners: SimBanner[];
	sources: string[];
	warnings: string[];
}
export interface SimRules {
	base5: number;
	soft5: number;
	hard5: number;
	base4: number;
	up5: number;
	up4: number;
}
export interface PoolState {
	pity5: number;
	pity4: number;
	guarantee5: boolean;
	guarantee4: boolean;
	total: number;
	fiveCount: number;
}
export interface ModeState {
	pools: Record<string, PoolState>;
	inventory: Record<string, number>;
	settings: Partial<Record<PoolKind, SimRules>>;
	nonUp?: string[];
	standardRewardClaimed?: boolean;
}
export interface SimUser {
	schema: 2;
	standard: ModeState;
	custom: ModeState;
}
export interface SimPull {
	item: SimItem;
	new: boolean;
	owned: number;
	up: boolean;
	pity: number;
	starlight: number;
	eidolon: boolean;
}
export interface SimResult {
	requestId: string;
	/** The next draw that consumed this result's repeat buttons. */
	continuationId?: string;
	banner: SimBanner;
	mode: SimMode;
	pulls: SimPull[];
	state: PoolState;
	createdAt: number;
	catalogUpdatedAt: number;
	/** Saved with the result so later custom-setting changes cannot alter its counter. */
	hardPity?: number;
	target?: string;
}

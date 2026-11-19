/** Preserve the server attached to the selected role, including newer UID ranges. */
export function resolveHsrRegion(uid: string, region?: string): string {
	if (region && /^prod_official_(usa|eur|asia|cht)$/.test(region))
		return region;
	if (/^6\d{8}$/.test(uid)) return "prod_official_usa";
	if (/^7\d{8}$/.test(uid)) return "prod_official_eur";
	if (/^8\d{8}$/.test(uid)) return "prod_official_asia";
	if (/^9\d{8}$/.test(uid)) return "prod_official_cht";
	throw new Error("Unknown HSR region; update the bound account.");
}

/**
 * Cross-site request guard for sensitive GET endpoints (the data export).
 *
 * Browsers send `Sec-Fetch-Site` on every request. We allow:
 * - `same-origin`: a fetch or link from MOONDAY's own pages;
 * - `none`: a user-initiated navigation (typed URL, bookmark, download);
 * - absent: non-browser clients such as curl, which the hook's loopback and
 *   Host checks already confine to this machine.
 * Anything else (`cross-site`, `same-site`, an empty or unknown value) is
 * rejected, so another site open in the browser cannot trigger the export.
 */
const ALLOWED_FETCH_SITES = new Set(['same-origin', 'none']);

export function isSameOriginFetch(headers: Headers): boolean {
	const site = headers.get('sec-fetch-site');
	if (site === null) return true;
	return ALLOWED_FETCH_SITES.has(site.trim().toLowerCase());
}

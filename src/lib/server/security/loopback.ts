/**
 * The first MVP is a private local application. Binding the Node adapter to
 * 127.0.0.1 is the primary boundary; this helper is defense in depth for an
 * accidental broad bind or proxy misconfiguration.
 */
export function isLoopbackAddress(address: string | undefined | null): boolean {
	if (!address) return false;
	const normalized = address
		.trim()
		.toLowerCase()
		.replace(/^\[|\]$/g, '')
		.split('%', 1)[0];
	if (normalized === 'localhost' || normalized === '::1') return true;
	const ipv4Parts = normalized.split('.');
	if (
		ipv4Parts.length === 4 &&
		ipv4Parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
	) {
		return Number(ipv4Parts[0]) === 127;
	}
	if (normalized.startsWith('::ffff:')) {
		return isLoopbackAddress(normalized.slice('::ffff:'.length));
	}
	return false;
}

export const LOCAL_ONLY_MESSAGE = 'MOONDAY is configured for local access only.';

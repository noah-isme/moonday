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

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function hostWithoutPort(host: string): string {
	const trimmed = host.trim().toLowerCase();
	if (trimmed.startsWith('[')) {
		const end = trimmed.indexOf(']');
		return end === -1 ? trimmed : trimmed.slice(0, end + 1);
	}
	// A bare IPv6 literal (no brackets) contains several colons and no port.
	if ((trimmed.match(/:/g) ?? []).length > 1) return trimmed;
	return trimmed.split(':', 1)[0];
}

/**
 * DNS-rebinding guard. Allows loopback host names on any port, plus the exact
 * host (with port) of the configured ORIGIN when one is set.
 */
export function isAllowedHost(hostHeader: string | null, origin: string | undefined): boolean {
	if (!hostHeader || !hostHeader.trim()) return false;
	const host = hostHeader.trim().toLowerCase();
	if (LOOPBACK_HOSTNAMES.has(hostWithoutPort(host))) return true;
	if (origin) {
		try {
			return host === new URL(origin).host.toLowerCase();
		} catch {
			return false;
		}
	}
	return false;
}

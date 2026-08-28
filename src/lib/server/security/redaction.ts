const REDACTED = '[REDACTED]';

/**
 * Redacts credentials from provider and transport errors before they reach a
 * terminal, log, or other user-facing diagnostic surface.
 */
export function redactSensitiveText(value: string): string {
	let redacted = value;

	redacted = redacted.replace(
		/(\b(?:authorization|proxy-authorization)\b["']?\s*[:=]\s*)(?:(?:bearer|basic|token)\s+)?(?:"[^"]*"|'[^']*'|`[^`]*`|[^\s,;}\]]+)/gi,
		`$1${REDACTED}`
	);
	redacted = redacted.replace(
		/(\b(?:cookie|set-cookie)\b["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|`[^`]*`|[^\r\n}]*)/gi,
		`$1${REDACTED}`
	);
	redacted = redacted.replace(
		/(\b(?:[A-Z0-9]+_)*(?:API_KEY|ACCESS_TOKEN|REFRESH_TOKEN|CLIENT_SECRET|SECRET|PASSWORD|PRIVATE_KEY|ENCRYPTION_KEY|DATABASE_URL)\b\s*[:=]\s*)(?:"[^"]*"|'[^']*'|`[^`]*`|[^\s,;}]*)/gi,
		`$1${REDACTED}`
	);
	redacted = redacted.replace(
		/(\b(?:x-api-key|api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|id[-_ ]?token|auth(?:entication)?[-_ ]?token|client[-_ ]?secret|private[-_ ]?key|secret|password|passwd|credential(?:s)?|authorization|proxy-authorization)\b["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|`[^`]*`|[^\s,;}\]]+)/gi,
		`$1${REDACTED}`
	);

	redacted = redacted.replace(/\b(Bearer|Basic|Token)\s+[^\s,;}\]]+/gi, `$1 ${REDACTED}`);
	redacted = redacted.replace(
		/((?:https?|postgres(?:ql)?):\/\/)[^\s:@/]+:[^@/\s]+@/gi,
		`$1${REDACTED}@`
	);

	return redacted.replace(
		/\b(?:sk-[A-Za-z0-9][A-Za-z0-9._-]{9,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g,
		REDACTED
	);
}

function rawErrorMessage(error: unknown): string {
	if (error instanceof Error) return error.message || error.name;
	if (typeof error === 'string') return error;
	try {
		const serialized = JSON.stringify(error);
		return serialized && serialized !== '{}' ? serialized : String(error);
	} catch {
		return String(error);
	}
}

/** Returns an error message safe for normal and debug output. */
export function safeErrorMessage(error: unknown, fallback = 'Unexpected failure'): string {
	const message = redactSensitiveText(rawErrorMessage(error)).trim();
	return message || fallback;
}

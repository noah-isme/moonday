import { redactSensitiveText } from '$lib/server/security/redaction';

/**
 * Structured server logging deliberately accepts only operational metadata.
 * Conversation text, prompts, model output, headers, and arbitrary error
 * messages are not part of the log shape.
 */
export type ServerLogContext = Partial<{
	route: string;
	operation: string;
	provider: string;
	model: string;
	requestType: string;
	code: string;
	status: number;
	phase: string;
	count: number;
	durationMs: number;
}>;

type LogLevel = 'info' | 'warn' | 'error';

const SAFE_OPERATIONAL_VALUE = /^[A-Za-z0-9_.:/-]+$/;

function safeOperationalValue(value: string): string {
	const redacted = redactSensitiveText(value).trim().slice(0, 160);
	return redacted && SAFE_OPERATIONAL_VALUE.test(redacted) ? redacted : '[REDACTED]';
}

const logMethods: Record<LogLevel, (...args: unknown[]) => void> = {
	info: (...args) => console.info(...args),
	warn: (...args) => console.warn(...args),
	error: (...args) => console.error(...args)
};

function safeContext(context: ServerLogContext | undefined) {
	if (!context) return undefined;

	const entries: Array<readonly [string, string | number | boolean]> = [];
	for (const [key, value] of Object.entries(context)) {
		if (value === undefined) continue;
		if (typeof value === 'number' || typeof value === 'boolean') {
			entries.push([key, value]);
		} else if (typeof value === 'string') {
			entries.push([key, safeOperationalValue(value)]);
		}
	}

	return Object.fromEntries(entries);
}

function write(level: LogLevel, event: string, context?: ServerLogContext, error?: unknown) {
	const record: Record<string, unknown> = {
		timestamp: new Date().toISOString(),
		level,
		event: safeOperationalValue(event)
	};
	const contextRecord = safeContext(context);
	if (contextRecord && Object.keys(contextRecord).length > 0) Object.assign(record, contextRecord);

	if (error !== undefined) {
		const candidate = error as {
			name?: string;
			status?: number;
			code?: string;
			cause?: { code?: string };
		};
		record.error = {
			name:
				typeof candidate?.name === 'string' ? safeOperationalValue(candidate.name) : 'UnknownError',
			...(typeof candidate?.status === 'number' ? { status: candidate.status } : {}),
			...(typeof candidate?.code === 'string'
				? { code: safeOperationalValue(candidate.code) }
				: {}),
			...(typeof candidate?.cause?.code === 'string'
				? { causeCode: safeOperationalValue(candidate.cause.code) }
				: {})
		};
	}

	logMethods[level](JSON.stringify(record));
}

export function logInfo(event: string, context?: ServerLogContext) {
	write('info', event, context);
}

export function logWarn(event: string, context?: ServerLogContext) {
	write('warn', event, context);
}

export function logError(event: string, error?: unknown, context?: ServerLogContext) {
	write('error', event, context, error);
}

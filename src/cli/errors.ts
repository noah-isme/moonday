import { redactSensitiveText, safeErrorMessage } from '../lib/server/security/redaction';

export { redactSensitiveText, safeErrorMessage } from '../lib/server/security/redaction';

/** Converts an unexpected failure into a concise, redacted CLI error. */
export function toCliError(error: unknown, fallback = 'Unexpected failure'): CliError {
	if (error instanceof CliError) return error;
	return new CliError(safeErrorMessage(error, fallback));
}

/** User-facing CLI failures: printed without a stack trace, mapped to an exit code. */
export class CliError extends Error {
	constructor(
		message: string,
		readonly exitCode: number = 1
	) {
		super(redactSensitiveText(message));
		this.name = 'CliError';
	}
}

/** Invalid command-line usage → exit code 2 (Unix convention). */
export class CliUsageError extends CliError {
	constructor(message: string) {
		super(message, 2);
		this.name = 'CliUsageError';
	}
}

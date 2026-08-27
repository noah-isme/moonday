/** User-facing CLI failures: printed without a stack trace, mapped to an exit code. */
export class CliError extends Error {
	constructor(
		message: string,
		readonly exitCode: number = 1
	) {
		super(message);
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

import { describe, expect, it } from 'vitest';
import { CliError, redactSensitiveText, safeErrorMessage, toCliError } from '../cli/errors';

describe('CLI error redaction', () => {
	it('redacts authorization headers, credential fields, cookies, and URL credentials', () => {
		const text = [
			'Authorization: Bearer live-bearer-secret',
			'x-api-key=live-api-secret',
			'password: live-password',
			'Cookie: session=live-cookie; theme=dark',
			'https://user:live-url-secret@example.test/path'
		].join(' | ');

		const redacted = redactSensitiveText(text);

		expect(redacted).not.toContain('live-bearer-secret');
		expect(redacted).not.toContain('live-api-secret');
		expect(redacted).not.toContain('live-password');
		expect(redacted).not.toContain('live-cookie');
		expect(redacted).not.toContain('live-url-secret');
		expect(redacted).toContain('[REDACTED]');
	});

	it('sanitizes unknown errors before they are turned into CLI errors', () => {
		const error = new Error('request failed: Authorization: Bearer secret-from-provider');
		const cliError = toCliError(error);

		expect(cliError).toBeInstanceOf(CliError);
		expect(cliError.message).not.toContain('secret-from-provider');
		expect(safeErrorMessage({ error: { api_key: 'secret-from-json' } })).not.toContain(
			'secret-from-json'
		);
		expect(safeErrorMessage('GROQ_API_KEY=secret-from-env')).not.toContain('secret-from-env');
		expect(safeErrorMessage('DATABASE_URL=postgres://user:password@example.test/db')).not.toContain(
			'password@example.test'
		);
	});
});

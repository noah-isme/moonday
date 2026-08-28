import { afterEach, describe, expect, it, vi } from 'vitest';
import { logError, logWarn } from './index';

describe('structured server logging', () => {
	afterEach(() => vi.restoreAllMocks());

	it('never writes provider credentials or arbitrary error text', () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		logError('provider.request_failed', new Error('Authorization: Bearer sk-live-secret-value'), {
			provider: 'groq',
			model: 'openai/gpt-oss-20b',
			operation: 'daily_chat'
		});

		const output = String(errorSpy.mock.calls[0]?.[0]);
		expect(output).toContain('provider.request_failed');
		expect(output).not.toContain('sk-live-secret-value');
		expect(output).not.toContain('Authorization');
		expect(output).not.toContain('Bearer');
	});

	it('allows only bounded operational metadata in warnings', () => {
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		logWarn('memory.embedding_unavailable', {
			operation: 'save',
			model: 'private prompt with spaces'
		});

		const output = String(warnSpy.mock.calls[0]?.[0]);
		expect(output).toContain('memory.embedding_unavailable');
		expect(output).toContain('[REDACTED]');
		expect(output).not.toContain('private prompt');
	});
});

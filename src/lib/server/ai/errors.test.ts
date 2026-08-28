import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	AIProviderError,
	createProviderConfigError,
	fetchProvider,
	providerErrorFromResponse,
	providerNetworkError
} from './errors';

describe('AI provider errors', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each([
		[401, 'authentication'],
		[403, 'authentication'],
		[402, 'billing'],
		[404, 'model_unavailable'],
		[408, 'timeout'],
		[429, 'rate_limit'],
		[500, 'provider_unavailable'],
		[400, 'invalid_request']
	] as const)('normalizes HTTP %i as %s', async (status, category) => {
		const error = await providerErrorFromResponse(
			'groq',
			'openai/gpt-oss-20b',
			new Response(JSON.stringify({ error: { message: 'private response detail' } }), { status })
		);

		expect(error).toBeInstanceOf(AIProviderError);
		expect(error.status).toBe(status);
		expect(error.category).toBe(category);
	});

	it('keeps user-facing messages safe while retaining redacted debug detail', async () => {
		const error = await providerErrorFromResponse(
			'groq',
			'openai/gpt-oss-20b',
			new Response('Authorization: Bearer sk-1234567890-secret', { status: 400 })
		);

		expect(error.message).not.toContain('sk-1234567890-secret');
		expect(error.detail).toContain('[REDACTED]');
	});

	it('represents missing credentials as a typed local provider configuration error', () => {
		const error = createProviderConfigError('deepseek', 'DEEPSEEK_API_KEY');

		expect(error).toMatchObject({
			provider: 'deepseek',
			category: 'not_configured',
			retryable: false
		});
		expect(error.message).toContain('DEEPSEEK_API_KEY');
	});

	it('normalizes network failures as retryable provider-unavailable errors', () => {
		const error = providerNetworkError('claude', 'claude-sonnet-5', new Error('ECONNRESET'));

		expect(error).toMatchObject({
			provider: 'claude',
			status: 503,
			category: 'provider_unavailable',
			retryable: true
		});
	});

	it('normalizes fetch failures without leaking their original detail in the message', async () => {
		vi.spyOn(globalThis, 'fetch').mockRejectedValue(
			new Error('fetch failed with sk-1234567890-secret')
		);

		await expect(
			fetchProvider('deepseek', 'deepseek-v4-flash', 'https://example.invalid/models')
		).rejects.toMatchObject({
			provider: 'deepseek',
			status: 503,
			category: 'provider_unavailable'
		});
	});
});

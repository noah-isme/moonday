import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkConfiguredProviderHealth, checkProviderHealth } from './health';
import { loadConfig } from '../config';

function mockedFetch(response: Response | Promise<Response>) {
	return vi.fn<typeof globalThis.fetch>().mockImplementation(async () => response);
}

describe('provider model health probes', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('checks Groq through GET /models and reports the configured model', async () => {
		const fetchMock = mockedFetch(
			new Response(JSON.stringify({ data: [{ id: 'openai/gpt-oss-20b' }] }), { status: 200 })
		);

		const result = await checkProviderHealth({
			provider: 'groq',
			config: loadConfig({ GROQ_API_KEY: 'groq-test-key' }),
			fetch: fetchMock
		});

		expect(result).toMatchObject({
			provider: 'groq',
			model: 'openai/gpt-oss-20b',
			status: 'available',
			modelCatalog: 'openai-compatible'
		});
		expect(result.models).toEqual(['openai/gpt-oss-20b']);
		expect(fetchMock).toHaveBeenCalledWith(
			'https://api.groq.com/openai/v1/models',
			expect.objectContaining({ method: 'GET' })
		);
	});

	it('uses the Anthropic model catalog and reports an unknown configured model honestly', async () => {
		const fetchMock = mockedFetch(
			new Response(JSON.stringify({ data: [{ id: 'claude-sonnet-5' }] }), { status: 200 })
		);

		const result = await checkProviderHealth({
			provider: 'claude',
			model: 'claude-never-listed',
			config: loadConfig({ ANTHROPIC_API_KEY: 'claude-test-key' }),
			fetch: fetchMock
		});

		expect(result.status).toBe('model_unavailable');
		expect(result.models).toEqual(['claude-sonnet-5']);
		expect(fetchMock).toHaveBeenCalledWith(
			'https://api.anthropic.com/v1/models',
			expect.objectContaining({
				method: 'GET',
				headers: expect.objectContaining({
					'x-api-key': 'claude-test-key',
					'anthropic-version': '2023-06-01'
				})
			})
		);
	});

	it('does not make a request for a provider without a model catalog', async () => {
		const fetchMock = vi.fn<typeof globalThis.fetch>();

		const result = await checkProviderHealth({
			provider: 'kiwi',
			config: loadConfig({ KIWI_API_KEY: 'kiwi-test-key' }),
			fetch: fetchMock
		});

		expect(result).toMatchObject({
			provider: 'kiwi',
			status: 'unsupported',
			modelCatalog: 'unsupported'
		});
		expect(result.message).toMatch(/does not expose a supported model catalog/i);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('reports missing credentials without probing', async () => {
		const fetchMock = vi.fn<typeof globalThis.fetch>();

		const result = await checkProviderHealth({
			provider: 'deepseek',
			config: loadConfig({}),
			fetch: fetchMock
		});

		expect(result.status).toBe('not_configured');
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it.each([
		[401, 'authentication_error'],
		[402, 'billing_error'],
		[404, 'model_unavailable'],
		[429, 'rate_limited'],
		[503, 'provider_unavailable']
	] as const)('maps provider status %i to %s', async (status, expectedStatus) => {
		const result = await checkProviderHealth({
			provider: 'groq',
			config: loadConfig({ GROQ_API_KEY: 'groq-test-key' }),
			fetch: mockedFetch(new Response('provider detail', { status }))
		});

		expect(result.status).toBe(expectedStatus);
	});

	it('returns timeout when the non-generation request aborts at the probe deadline', async () => {
		const fetchMock = vi.fn<typeof globalThis.fetch>((_input, init) => {
			return new Promise<Response>((_resolve, reject) => {
				init?.signal?.addEventListener('abort', () => {
					reject(new DOMException('aborted', 'AbortError'));
				});
			});
		});

		const result = await checkProviderHealth({
			provider: 'groq',
			config: loadConfig({ GROQ_API_KEY: 'groq-test-key' }),
			fetch: fetchMock,
			timeoutMs: 1
		});

		expect(result.status).toBe('timeout');
	});

	it('checks all providers independently without faking Kiwi availability', async () => {
		const fetchMock = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValue(
				new Response(JSON.stringify({ data: [{ id: 'openai/gpt-oss-20b' }] }), { status: 200 })
			);

		const results = await checkConfiguredProviderHealth({
			config: loadConfig({ GROQ_API_KEY: 'groq-test-key' }),
			fetch: fetchMock
		});

		expect(results).toHaveLength(4);
		expect(results.find((result) => result.provider === 'groq')?.status).toBe('available');
		expect(results.find((result) => result.provider === 'kiwi')?.status).toBe('unsupported');
	});
});

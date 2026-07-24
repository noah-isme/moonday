import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '$env/dynamic/private';
import { DEFAULT_KIWI_MODEL, KiwiProvider } from './kiwi';

describe('KiwiProvider', () => {
	afterEach(() => {
		vi.restoreAllMocks();
		(env as unknown as Record<string, string | undefined>).KIWI_API_KEY = undefined;
		(env as unknown as Record<string, string | undefined>).KIWI_BASE_URL = undefined;
		(env as unknown as Record<string, string | undefined>).KIWI_MODEL = undefined;
	});

	it('uses the configured Kiwi endpoint and default Qwen model', async () => {
		(env as unknown as Record<string, string | undefined>).KIWI_API_KEY = 'kiwi-test-key';
		const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [{ message: { content: 'Hello from Kiwi' } }],
					usage: { prompt_tokens: 12, completion_tokens: 4 }
				}),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			)
		);

		const result = await new KiwiProvider().generateChat({
			messages: [{ role: 'user', content: 'Hello' }],
			stream: false
		});

		expect(result).toMatchObject({
			content: 'Hello from Kiwi',
			provider: 'kiwi',
			model: DEFAULT_KIWI_MODEL,
			inputTokens: 12,
			outputTokens: 4
		});
		expect(fetchMock).toHaveBeenCalledWith(
			'https://api.kiwillm.in/v1/chat/completions',
			expect.objectContaining({
				method: 'POST',
				headers: expect.objectContaining({ Authorization: 'Bearer kiwi-test-key' })
			})
		);
	});

	it('serializes image and video inputs as OpenAI-compatible content blocks', async () => {
		(env as unknown as Record<string, string | undefined>).KIWI_API_KEY = 'kiwi-test-key';
		const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			new Response(JSON.stringify({ choices: [{ message: { content: 'Media understood' } }] }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			})
		);

		await new KiwiProvider().generateChat({
			messages: [
				{
					role: 'user',
					content: 'What happened here?',
					images: [{ mediaType: 'image/png', data: 'image-data' }],
					videos: [{ mediaType: 'video/mp4', data: 'video-data' }]
				}
			],
			stream: false
		});

		const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
		const body = JSON.parse(String(request.body));
		expect(body.messages[0].content).toEqual([
			{ type: 'text', text: 'What happened here?' },
			{
				type: 'image_url',
				image_url: { url: 'data:image/png;base64,image-data' }
			},
			{
				type: 'video_url',
				video_url: { url: 'data:video/mp4;base64,video-data', fps: 2 }
			}
		]);
	});
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatStore } from '$lib/stores/chat.svelte';
import { uiStore } from '$lib/stores/ui.svelte';
import { buildCoViewerPayload } from '$lib/chat/co-viewer-payload';
import type { ImageAttachment, UrlContext } from '$lib/types/multimodal';
import { installFakeRaf, mockFetchStreaming } from './helpers/chat-stream';

const STALE = '2020-01-01T00:00:00.000Z';
const LINK: UrlContext = { url: 'https://example.com/a', title: 'A post', content: 'Text.' };
const SHOT: ImageAttachment = {
	id: 'img-1',
	name: 'shot.png',
	mediaType: 'image/png',
	dataUrl: 'data:image/png;base64,AAAA'
};

function newStore() {
	const store = new ChatStore();
	store.activeId = 'conv-1';
	store.conversations = [
		{
			id: 'conv-1',
			title: 'Reflections',
			activeCharacterId: 'friendly',
			createdAt: STALE,
			updatedAt: STALE
		}
	];
	store.messages['conv-1'] = [];
	return store;
}

function lastRequestBody() {
	const call = vi.mocked(globalThis.fetch).mock.calls.at(-1);
	return JSON.parse(String(call?.[1]?.body));
}

describe('session-only shared context', () => {
	beforeEach(() => {
		uiStore.reset();
		installFakeRaf();
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		uiStore.reset();
	});

	it('a co-viewer send with a link puts coViewerMode and urlContext in the request body', async () => {
		mockFetchStreaming(64, { tokens: ['ok'] });
		const store = newStore();
		const withLink = buildCoViewerPayload({
			content: 'this',
			mode: 'read_the_room',
			images: [],
			urlContext: LINK
		})!;
		await store.sendMessage(withLink.message, withLink.options);
		const body = lastRequestBody();
		expect(body.coViewerMode).toBe('read_the_room');
		expect(body.urlContext).toEqual(LINK);
		expect(body.doNotRemember).toBe(true);

		mockFetchStreaming(64, { tokens: ['ok'] });
		const removed = buildCoViewerPayload({
			content: 'this',
			mode: 'read_the_room',
			images: [],
			urlContext: null
		})!;
		await store.sendMessage(removed.message, removed.options);
		const second = lastRequestBody();
		expect(second.coViewerMode).toBe('read_the_room');
		expect(second).not.toHaveProperty('urlContext');
	});

	it('stores sharedContext on the user message only', async () => {
		mockFetchStreaming(64, { tokens: ['I ', 'see.'] });
		const store = newStore();
		await store.sendMessage('look', { images: [SHOT], urlContext: LINK });

		const messages = store.messages['conv-1'];
		const user = messages.find((m) => m.role === 'user');
		const assistant = messages.find((m) => m.role === 'assistant');
		expect(user?.sharedContext).toEqual([
			{ kind: 'image', label: 'shot.png' },
			{ kind: 'link', label: 'A post' }
		]);
		// Survives the start-event re-key to the server id.
		expect(user?.id).toBe('u1');
		expect(assistant).toBeDefined();
		expect(assistant).not.toHaveProperty('sharedContext');
	});

	it('leaves sharedContext off a plain send', async () => {
		mockFetchStreaming(64, { tokens: ['ok'] });
		const store = newStore();
		await store.sendMessage('hello');
		for (const message of store.messages['conv-1']) {
			expect(message).not.toHaveProperty('sharedContext');
		}
	});

	it('calls onAccepted only when the server accepts the send', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue({
			ok: false,
			status: 400,
			json: async () => ({ error: { message: 'Image context needs a vision provider.' } })
		} as unknown as Response);
		const store = newStore();
		const onAccepted = vi.fn();
		await store.sendMessage('look', { images: [SHOT], onAccepted });
		expect(onAccepted).not.toHaveBeenCalled();
		expect(store.error).toBe('Image context needs a vision provider.');
		expect(lastRequestBody()).not.toHaveProperty('onAccepted');

		mockFetchStreaming(64, { tokens: ['ok'] });
		await store.sendMessage('look', { images: [SHOT], onAccepted });
		expect(onAccepted).toHaveBeenCalledTimes(1);
	});

	it('hideSharedContext removes the note from that message', async () => {
		mockFetchStreaming(64, { tokens: ['ok'] });
		const store = newStore();
		await store.sendMessage('look', { urlContext: LINK });
		store.hideSharedContext('u1');
		const user = store.messages['conv-1'].find((m) => m.id === 'u1');
		expect(user).toBeDefined();
		expect(user).not.toHaveProperty('sharedContext');
	});

	it('is absent after hydrateFromServer', async () => {
		mockFetchStreaming(64, { tokens: ['ok'] });
		const store = newStore();
		await store.sendMessage('look', { images: [SHOT] });
		expect(store.messages['conv-1'][0].sharedContext).toBeDefined();

		vi.spyOn(globalThis, 'fetch').mockResolvedValue({
			ok: true,
			json: async () => ({
				conversations: store.conversations,
				messages: {
					'conv-1': [
						// Even a payload that somehow carried the field must not restore it.
						{
							id: 'u1',
							role: 'user',
							content: 'look',
							createdAt: STALE,
							sharedContext: [{ kind: 'image', label: 'shot.png' }]
						},
						{ id: 'a1', role: 'assistant', content: 'ok', createdAt: STALE }
					]
				}
			})
		} as unknown as Response);
		await store['hydrateFromServer']();

		expect(store.messages['conv-1']).toHaveLength(2);
		for (const message of store.messages['conv-1']) {
			expect(message).not.toHaveProperty('sharedContext');
		}
	});
});

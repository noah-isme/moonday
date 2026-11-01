import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ChatStore } from '../lib/stores/chat.svelte';

describe('ChatStore isRerolling and guard clauses', () => {
	beforeEach(() => {
		vi.restoreAllMocks();
	});

	it('should initialize isRerolling as false', () => {
		const store = new ChatStore();
		expect(store.isRerolling).toBe(false);
	});

	it('should not reroll if there is no active conversation or messages', async () => {
		const store = new ChatStore();
		store.activeId = null;

		const spyFetch = vi.spyOn(globalThis, 'fetch');
		await store.rerollLastMessage();
		expect(spyFetch).not.toHaveBeenCalled();
		expect(store.isRerolling).toBe(false);
	});

	it('should respect isStreaming, isThinking, or isRerolling guard clause', async () => {
		const store = new ChatStore();
		store.activeId = 'conv-1';
		store.messages['conv-1'] = [
			{ id: '1', role: 'user', content: 'hello', createdAt: new Date().toISOString() },
			{ id: '2', role: 'assistant', content: 'hi', createdAt: new Date().toISOString() }
		];

		const spyFetch = vi.spyOn(globalThis, 'fetch');

		// Test isStreaming guard
		store.isStreaming = true;
		await store.rerollLastMessage();
		expect(spyFetch).not.toHaveBeenCalled();
		store.isStreaming = false;

		// Test isThinking guard
		store.isThinking = true;
		await store.rerollLastMessage();
		expect(spyFetch).not.toHaveBeenCalled();
		store.isThinking = false;

		// Test isRerolling guard
		store.isRerolling = true;
		await store.rerollLastMessage();
		expect(spyFetch).not.toHaveBeenCalled();
		store.isRerolling = false;
	});

	it('should set isRerolling during the fetch flow and reset on completion', async () => {
		const store = new ChatStore();
		store.activeId = 'conv-1';
		store.messages['conv-1'] = [
			{ id: '1', role: 'user', content: 'hello', createdAt: new Date().toISOString() },
			{ id: '2', role: 'assistant', content: 'hi', createdAt: new Date().toISOString() }
		];

		// Mock a successful fetch that returns readable stream or similar
		const mockReader = {
			read: vi.fn().mockResolvedValue({ done: true, value: new Uint8Array() }),
			releaseLock: vi.fn()
		};
		const mockResponse = {
			ok: true,
			body: {
				getReader: () => mockReader
			}
		};
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse as unknown as Response);

		const promise = store.rerollLastMessage();
		// In the middle of execution, isRerolling should be true
		expect(store.isRerolling).toBe(true);

		await promise;
		// After execution, isRerolling should be false
		expect(store.isRerolling).toBe(false);
	});
});

describe('ChatStore response feedback', () => {
	const createdAt = new Date().toISOString();

	function storeWithReply() {
		const store = new ChatStore();
		store.activeId = 'conv-1';
		store.messages['conv-1'] = [
			{ id: 'user-1', role: 'user', content: 'hello', createdAt, persisted: true },
			{ id: 'reply-1', role: 'assistant', content: 'hi', createdAt, persisted: true }
		];
		return store;
	}

	function reply(store: ChatStore) {
		return store.messages['conv-1'].find((message) => message.id === 'reply-1');
	}

	beforeEach(() => {
		vi.restoreAllMocks();
	});

	it('sets feedbackType on the message after a successful rating', async () => {
		const store = storeWithReply();
		const spyFetch = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValue(new Response(JSON.stringify({ feedback: {} }), { status: 200 }));

		expect(await store.recordResponseFeedback('reply-1', 'too_long')).toBe(true);
		expect(reply(store)?.feedbackType).toBe('too_long');
		expect(spyFetch).toHaveBeenCalledWith(
			'/api/feedback',
			expect.objectContaining({ method: 'POST' })
		);
	});

	it('leaves the message unrated when saving fails', async () => {
		const store = storeWithReply();
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			new Response(JSON.stringify({ error: { message: 'Unable to save feedback.' } }), {
				status: 500
			})
		);

		expect(await store.recordResponseFeedback('reply-1', 'helpful')).toBe(false);
		expect(reply(store)?.feedbackType).toBeUndefined();
		expect(store.error).toBe('Unable to save feedback.');
	});

	it('removes feedbackType once the server confirms the delete with 204', async () => {
		const store = storeWithReply();
		store.messages['conv-1'][1] = { ...store.messages['conv-1'][1], feedbackType: 'helpful' };
		const spyFetch = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValue(new Response(null, { status: 204 }));

		expect(await store.clearResponseFeedback('reply-1')).toBe(true);
		expect(spyFetch).toHaveBeenCalledWith(
			'/api/feedback',
			expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ messageId: 'reply-1' }) })
		);
		expect(reply(store)).not.toHaveProperty('feedbackType');
		expect(store.error).toBeNull();
	});

	it('keeps the rating and reports an error when the delete fails', async () => {
		const store = storeWithReply();
		store.messages['conv-1'][1] = { ...store.messages['conv-1'][1], feedbackType: 'helpful' };
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			new Response(JSON.stringify({ error: { message: 'Unable to clear feedback.' } }), {
				status: 500
			})
		);

		expect(await store.clearResponseFeedback('reply-1')).toBe(false);
		expect(reply(store)?.feedbackType).toBe('helpful');
		expect(store.error).toBe('Unable to clear feedback.');
	});

	it('falls back to a clear-feedback message when the request itself fails', async () => {
		const store = storeWithReply();
		store.messages['conv-1'][1] = { ...store.messages['conv-1'][1], feedbackType: 'too_generic' };
		vi.spyOn(globalThis, 'fetch').mockRejectedValue('offline');

		expect(await store.clearResponseFeedback('reply-1')).toBe(false);
		expect(reply(store)?.feedbackType).toBe('too_generic');
		expect(store.error).toBe('Unable to clear feedback.');
	});
});

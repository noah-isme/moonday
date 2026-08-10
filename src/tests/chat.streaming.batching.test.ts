import { describe, it, expect, vi, afterEach } from 'vitest';
import { ChatStore } from '$lib/stores/chat.svelte';

const TOKENS = Array.from({ length: 200 }, (_, i) => `t${i} `);

function sseBody() {
	const events = [
		{ type: 'start', conversationId: 'conv-1', userMessageId: 'u1' },
		...TOKENS.map((content) => ({ type: 'token', content })),
		{
			type: 'done',
			assistantMessageId: 'server-assistant-1',
			conversationTitle: 'A useful topic'
		}
	];
	return events.map((e) => `data: ${JSON.stringify(e)}\n`).join('');
}

function mockFetchStreaming(chunkSize = 64) {
	const bytes = new TextEncoder().encode(sseBody());
	let offset = 0;
	const reader = {
		read: async () => {
			// Yield to the macrotask queue so simulated frames can run between reads,
			// the way a real network stream would.
			await new Promise((r) => setTimeout(r, 0));
			if (offset >= bytes.length) return { done: true, value: undefined };
			const slice = bytes.slice(offset, offset + chunkSize);
			offset += chunkSize;
			return { done: false, value: slice };
		},
		releaseLock: () => {}
	};
	vi.spyOn(globalThis, 'fetch').mockResolvedValue({
		ok: true,
		body: { getReader: () => reader }
	} as unknown as Response);
}

/** Simulate a browser frame clock so the batcher's rAF path is exercised. */
function installFakeRaf() {
	let flushes = 0;
	const queue: FrameRequestCallback[] = [];
	globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
		queue.push(cb);
		// Stand in for the next repaint at a realistic ~60fps cadence, while tokens
		// keep arriving faster than that.
		setTimeout(() => {
			const i = queue.indexOf(cb);
			if (i === -1) return; // cancelled
			queue.splice(i, 1);
			flushes++;
			cb(0);
		}, 16);
		return queue.length;
	}) as typeof requestAnimationFrame;
	globalThis.cancelAnimationFrame = ((handle: number) => {
		queue.splice(0, queue.length);
		void handle;
	}) as typeof cancelAnimationFrame;
	return { flushCount: () => flushes };
}

describe('streamed token batching', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('applies every token exactly once while coalescing state writes', async () => {
		const raf = installFakeRaf();
		mockFetchStreaming();

		const store = new ChatStore();
		store.activeId = 'conv-1';
		store.conversations = [
			{
				id: 'conv-1',
				title: 'Reflections with Friendly MOONDAY',
				activeCharacterId: 'friendly',
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString()
			}
		];
		store.messages['conv-1'] = [];

		await store.sendMessage('hello');

		const msgs = store.messages['conv-1'] ?? [];
		const assistant = msgs.filter((m) => m.role === 'assistant').pop();

		// No token may be lost or duplicated, including across the final ID swap.
		expect(assistant?.content).toBe(TOKENS.join(''));
		expect(store.activeConversation?.title).toBe('A useful topic');

		// And the whole reply must cost far fewer writes than it has tokens.
		expect(raf.flushCount()).toBeGreaterThan(0);
		expect(raf.flushCount()).toBeLessThan(TOKENS.length / 4);
	});
});

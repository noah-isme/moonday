import { vi } from 'vitest';

// Shared SSE / fake-frame-clock helpers for the chat streaming suites.

export const TOKENS = Array.from({ length: 200 }, (_, i) => `t${i} `);

export type StartEmotion = { primaryEmotion: string; moodScore: number; confidence?: number };

export type SseOptions = {
	tokens?: string[];
	emotion?: StartEmotion;
	/** `safety` payload on the start event (crisis flag). */
	safety?: Record<string, unknown>;
	/** Extra fields merged into the `start` event (e.g. `usedMemories`). */
	startExtras?: Record<string, unknown>;
	/** Extra events emitted between `start` and the first token. */
	afterStart?: Record<string, unknown>[];
	/** How the stream ends: a `done` event (default), an `error` event, or nothing. */
	end?: 'done' | 'error' | 'none';
};

const TERMINAL_EVENTS = {
	done: [
		{ type: 'done', assistantMessageId: 'server-assistant-1', conversationTitle: 'A useful topic' }
	],
	error: [{ type: 'error', error: { code: 'PROVIDER_ERROR', message: 'Provider failed.' } }],
	none: []
};

export function sseBody({
	tokens = TOKENS,
	emotion,
	safety,
	startExtras,
	afterStart = [],
	end = 'done'
}: SseOptions = {}) {
	const events = [
		{
			type: 'start',
			conversationId: 'conv-1',
			userMessageId: 'u1',
			...(emotion ? { emotion } : {}),
			...(safety ? { safety } : {}),
			...startExtras
		},
		...afterStart,
		...tokens.map((content) => ({ type: 'token', content })),
		...TERMINAL_EVENTS[end]
	];
	return events.map((e) => `data: ${JSON.stringify(e)}\n`).join('');
}

export function mockFetchStreaming(chunkSize = 64, options: SseOptions = {}) {
	const bytes = new TextEncoder().encode(sseBody(options));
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
export function installFakeRaf() {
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

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { ChatStore, type ChatMessage } from '$lib/stores/chat.svelte';
import { uiStore, type MoonActivity } from '$lib/stores/ui.svelte';
import { UNKNOWN_CONFIDENCE } from '$lib/emotion/palette';

const TOKENS = Array.from({ length: 200 }, (_, i) => `t${i} `);

type StartEmotion = { primaryEmotion: string; moodScore: number; confidence?: number };

type SseOptions = {
	tokens?: string[];
	emotion?: StartEmotion;
	/** `safety` payload on the start event (crisis flag). */
	safety?: Record<string, unknown>;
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

function sseBody({
	tokens = TOKENS,
	emotion,
	safety,
	afterStart = [],
	end = 'done'
}: SseOptions = {}) {
	const events = [
		{
			type: 'start',
			conversationId: 'conv-1',
			userMessageId: 'u1',
			...(emotion ? { emotion } : {}),
			...(safety ? { safety } : {})
		},
		...afterStart,
		...tokens.map((content) => ({ type: 'token', content })),
		...TERMINAL_EVENTS[end]
	];
	return events.map((e) => `data: ${JSON.stringify(e)}\n`).join('');
}

function mockFetchStreaming(chunkSize = 64, options: SseOptions = {}) {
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
	beforeEach(() => {
		uiStore.reset();
	});

	afterEach(() => {
		vi.restoreAllMocks();
		uiStore.reset();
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

function newStore(messages: ChatMessage[] = []) {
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
	store.messages['conv-1'] = messages;
	return store;
}

function persistedTurn(): ChatMessage[] {
	const createdAt = new Date().toISOString();
	return [
		{ id: 'u1', role: 'user', content: 'earlier', persisted: true, createdAt },
		{
			id: 'a1',
			role: 'assistant',
			content: 'earlier reply',
			persisted: true,
			emotionLabel: 'calm',
			moodScore: 1,
			createdAt
		}
	];
}

/** Record every turn-activity transition, collapsing consecutive repeats. */
function recordActivity() {
	const transitions: MoonActivity[] = [];
	const original = uiStore.setActivity.bind(uiStore);
	vi.spyOn(uiStore, 'setActivity').mockImplementation((activity) => {
		if (transitions.at(-1) !== activity) transitions.push(activity);
		original(activity);
	});
	return transitions;
}

function lastAssistant(store: ChatStore) {
	return (store.messages['conv-1'] ?? []).filter((m) => m.role === 'assistant').pop();
}

function userMessage(store: ChatStore, id: string) {
	return (store.messages['conv-1'] ?? []).find((m) => m.role === 'user' && m.id === id);
}

const SHORT_TOKENS = ['I ', 'hear ', 'you', '.'];
const ANXIOUS: StartEmotion = { primaryEmotion: 'anxious', moodScore: -2, confidence: 0.8 };

describe('start emotion drives the moon in every streaming loop', () => {
	beforeEach(() => {
		uiStore.reset();
		// Clear any hold left by an earlier case, as the plan requires.
		uiStore.setAffect({ label: 'neutral', confidence: 0, moodScore: 0 }, { force: true });
		installFakeRaf();
	});

	afterEach(() => {
		vi.restoreAllMocks();
		uiStore.reset();
	});

	it('sendMessage applies the affect and passes thinking -> speaking -> idle', async () => {
		mockFetchStreaming(64, { tokens: SHORT_TOKENS, emotion: ANXIOUS });
		const transitions = recordActivity();
		const pulse = vi.spyOn(uiStore.mouth, 'pulse');
		const store = newStore();

		await store.sendMessage('hello');

		expect(uiStore.affect.label).toBe('anxious');
		expect(uiStore.affect.confidence).toBe(0.8);
		expect(uiStore.affect.moodScore).toBe(-2);
		const assistant = lastAssistant(store);
		expect(assistant?.id).toBe('server-assistant-1');
		expect(assistant?.content).toBe(SHORT_TOKENS.join(''));
		expect(assistant?.emotionLabel).toBe('anxious');
		expect(assistant?.emotionConfidence).toBe(0.8);
		// The tag belongs to the user's message (re-keyed to the server ID by start).
		const user = userMessage(store, 'u1');
		expect(user?.content).toBe('hello');
		expect(user?.emotionLabel).toBe('anxious');
		expect(user?.emotionConfidence).toBe(0.8);
		expect(user?.moodScore).toBe(-2);
		expect(transitions).toEqual(['thinking', 'speaking', 'idle']);
		expect(uiStore.activity).toBe('idle');
		expect(pulse).toHaveBeenCalledTimes(SHORT_TOKENS.length);
	});

	it('editMessage applies the affect and passes thinking -> speaking -> idle', async () => {
		mockFetchStreaming(64, { tokens: SHORT_TOKENS, emotion: ANXIOUS });
		const transitions = recordActivity();
		const store = newStore(persistedTurn());

		await store.editMessage('u1', 'edited');

		expect(uiStore.affect.label).toBe('anxious');
		expect(uiStore.affect.confidence).toBe(0.8);
		const assistant = lastAssistant(store);
		expect(assistant?.content).toBe(SHORT_TOKENS.join(''));
		expect(assistant?.emotionLabel).toBe('anxious');
		expect(assistant?.emotionConfidence).toBe(0.8);
		const user = userMessage(store, 'u1');
		expect(user?.content).toBe('edited');
		expect(user?.emotionLabel).toBe('anxious');
		expect(user?.emotionConfidence).toBe(0.8);
		expect(transitions).toEqual(['thinking', 'speaking', 'idle']);
		expect(uiStore.activity).toBe('idle');
	});

	it('a safety-flagged start marks the user message and keeps the moon gentle', async () => {
		const HAPPY = { primaryEmotion: 'happy', moodScore: 2, confidence: 0.8 };
		mockFetchStreaming(64, {
			tokens: SHORT_TOKENS,
			emotion: HAPPY,
			safety: { flagged: true, category: 'self', language: 'en' }
		});
		const transitions = recordActivity();
		const store = newStore();

		await store.sendMessage('I want to end my life');

		const user = userMessage(store, 'u1');
		expect(user?.safety).toEqual({ category: 'self', language: 'en' });
		expect(uiStore.gentle).toBe(true);
		// Affect is still applied while gentle; only sparkles/bounce are suppressed.
		expect(uiStore.affect.label).toBe('happy');
		const assistant = lastAssistant(store);
		expect(assistant?.content).toBe(SHORT_TOKENS.join(''));
		expect(assistant?.safety).toBeUndefined();
		expect(transitions).toEqual(['thinking', 'speaking', 'idle']);
		expect(uiStore.activity).toBe('idle');
	});

	it('an unflagged or malformed safety payload leaves the turn ungentle', async () => {
		mockFetchStreaming(64, {
			tokens: SHORT_TOKENS,
			emotion: ANXIOUS,
			safety: { flagged: false, category: 'self', language: 'en' }
		});
		const store = newStore();

		await store.sendMessage('hello');

		expect(userMessage(store, 'u1')?.safety).toBeUndefined();
		expect(uiStore.gentle).toBe(false);
	});

	it('editMessage flags the edited user message and clears the flag on a neutral edit', async () => {
		mockFetchStreaming(64, {
			tokens: SHORT_TOKENS,
			emotion: ANXIOUS,
			safety: { flagged: true, category: 'others', language: 'id' }
		});
		const store = newStore(persistedTurn());

		await store.editMessage('u1', 'edited');
		expect(userMessage(store, 'u1')?.safety).toEqual({ category: 'others', language: 'id' });
		expect(uiStore.gentle).toBe(true);

		vi.restoreAllMocks();
		mockFetchStreaming(64, { tokens: SHORT_TOKENS, emotion: ANXIOUS });
		await store.editMessage('u1', 'edited again');
		expect(userMessage(store, 'u1')?.safety).toBeUndefined();
	});

	it('rerollLastMessage uses UNKNOWN_CONFIDENCE when the start event has none', async () => {
		mockFetchStreaming(64, {
			tokens: SHORT_TOKENS,
			emotion: { primaryEmotion: 'anxious', moodScore: -2 }
		});
		const transitions = recordActivity();
		const store = newStore(persistedTurn());

		await store.rerollLastMessage();

		expect(uiStore.affect.label).toBe('anxious');
		expect(uiStore.affect.confidence).toBe(UNKNOWN_CONFIDENCE);
		const assistant = lastAssistant(store);
		expect(assistant?.content).toBe(SHORT_TOKENS.join(''));
		expect(assistant?.emotionLabel).toBe('anxious');
		expect(assistant?.emotionConfidence).toBe(UNKNOWN_CONFIDENCE);
		const user = userMessage(store, 'u1');
		expect(user?.emotionLabel).toBe('anxious');
		expect(user?.emotionConfidence).toBe(UNKNOWN_CONFIDENCE);
		expect(transitions).toEqual(['thinking', 'speaking', 'idle']);
		expect(uiStore.activity).toBe('idle');
	});

	it('falls back to neutral for an unknown label', async () => {
		mockFetchStreaming(64, {
			tokens: SHORT_TOKENS,
			emotion: { primaryEmotion: 'ecstatic', moodScore: 2, confidence: 0.9 }
		});
		const store = newStore();

		await store.sendMessage('hello');

		expect(uiStore.affect.label).toBe('neutral');
		expect(lastAssistant(store)?.emotionLabel).toBe('neutral');
	});

	it('status events re-arm thinking until tokens resume speaking', async () => {
		mockFetchStreaming(64, {
			tokens: SHORT_TOKENS,
			emotion: ANXIOUS,
			afterStart: [{ type: 'status', message: 'Searching the web' }]
		});
		const transitions = recordActivity();
		const store = newStore();

		await store.sendMessage('hello');

		expect(transitions).toEqual(['thinking', 'speaking', 'thinking', 'speaking', 'idle']);
		expect(lastAssistant(store)?.status).toBeUndefined();
	});

	it.each(['error', 'none'] as const)(
		'returns to idle when tokens are still buffered as the stream ends (%s)',
		async (end) => {
			// One large chunk: the tokens and the terminal event parse before any frame
			// flushes, so the final flush runs after the loop has already gone idle.
			mockFetchStreaming(4096, { tokens: SHORT_TOKENS, emotion: ANXIOUS, end });
			const transitions = recordActivity();
			const store = newStore();

			await store.sendMessage('hello');

			expect(transitions.at(-1)).toBe('idle');
			expect(uiStore.activity).toBe('idle');
		}
	);

	it('sendMessage keeps its reply, emotion and safety card on its own conversation after a switch', async () => {
		mockFetchStreaming(64, {
			emotion: ANXIOUS,
			safety: { flagged: true, category: 'self', language: 'en' }
		});
		const store = newStore();
		const otherUserMessage: ChatMessage = {
			id: 'other-user',
			role: 'user',
			content: 'A different conversation.',
			persisted: true,
			createdAt: new Date().toISOString()
		};
		store.messages['conv-2'] = [otherUserMessage];

		const send = store.sendMessage('I want to end my life');
		store.activeId = 'conv-2';
		await send;

		const user = userMessage(store, 'u1');
		expect(user?.safety).toEqual({ category: 'self', language: 'en' });
		expect(user?.emotionLabel).toBe('anxious');
		expect(lastAssistant(store)?.content).toBe(TOKENS.join(''));
		expect(store.messages['conv-2']).toEqual([otherUserMessage]);
	});

	it('rerollLastMessage keeps every token when the user switches conversation mid-stream', async () => {
		mockFetchStreaming(64, { emotion: ANXIOUS });
		const store = newStore(persistedTurn());

		const reroll = store.rerollLastMessage();
		store.activeId = 'conv-2';
		await reroll;

		expect(lastAssistant(store)?.content).toBe(TOKENS.join(''));
	});
});

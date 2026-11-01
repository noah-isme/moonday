import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { ChatStore, type ChatMessage } from '$lib/stores/chat.svelte';
import { uiStore } from '$lib/stores/ui.svelte';
import type { ImageAttachment, UrlContext } from '$lib/types/multimodal';
import { installFakeRaf, mockFetchStreaming, type StartEmotion } from './helpers/chat-stream';

const SHORT_TOKENS = ['I ', 'hear ', 'you', '.'];
const SHORT_REPLY = SHORT_TOKENS.join('');
const ANXIOUS: StartEmotion = { primaryEmotion: 'anxious', moodScore: -2, confidence: 0.8 };
const STALE = '2020-01-01T00:00:00.000Z';
const SHOT: ImageAttachment = {
	id: 'img-1',
	name: 'screenshot.png',
	mediaType: 'image/png',
	dataUrl: 'data:image/png;base64,AAAA'
};
const LINK: UrlContext = {
	url: 'https://www.example.com/post/1',
	title: 'A viral post',
	content: 'Preview text.'
};

/** A non-2xx `/api/chat` response carrying the server's error copy. */
function rejected(message: string) {
	return new Response(JSON.stringify({ error: { message } }), { status: 503 });
}

function turn(
	userId: string,
	userContent: string,
	assistantId: string,
	assistantContent: string
): ChatMessage[] {
	const createdAt = STALE;
	return [
		{ id: userId, role: 'user', content: userContent, persisted: true, createdAt },
		{
			id: assistantId,
			role: 'assistant',
			content: assistantContent,
			persisted: true,
			emotionLabel: 'calm',
			moodScore: 1,
			emotionConfidence: 0.5,
			createdAt
		}
	];
}

function newStore(messages: ChatMessage[] = []) {
	const store = new ChatStore();
	store.activeId = 'conv-1';
	store.conversations = [
		{
			id: 'conv-1',
			title: 'Reflections with Friendly MOONDAY',
			activeCharacterId: 'friendly',
			createdAt: STALE,
			updatedAt: STALE
		}
	];
	store.messages['conv-1'] = messages;
	return store;
}

function assistants(store: ChatStore) {
	return (store.messages['conv-1'] ?? []).filter((m) => m.role === 'assistant');
}

function lastAssistant(store: ChatStore) {
	return assistants(store).pop();
}

/** Body of the most recent `/api/chat` request. */
function lastRequestBody() {
	const call = vi.mocked(globalThis.fetch).mock.calls.at(-1);
	return JSON.parse(String(call?.[1]?.body));
}

/** Make `/api/chat` answer 200 with a stream whose `read()` rejects with `reason`. */
function mockFetchReadRejecting(reason: unknown) {
	const reader = {
		read: async () => {
			throw reason;
		},
		releaseLock: () => {}
	};
	vi.spyOn(globalThis, 'fetch').mockResolvedValue({
		ok: true,
		body: { getReader: () => reader }
	} as unknown as Response);
}

/** Run `callback` the first time the stream is read, i.e. after the flow has set up the reply. */
async function onFirstRead(callback: () => void) {
	const response = await fetch('/api/chat');
	const reader = response.body!.getReader();
	const read = reader.read.bind(reader);
	let first = true;
	reader.read = async () => {
		if (first) {
			first = false;
			callback();
		}
		return read();
	};
}

type Flow = {
	name: string;
	messages: () => ChatMessage[];
	run: (store: ChatStore) => Promise<void>;
	fallback: string;
};

const FLOWS: Flow[] = [
	{
		name: 'sendMessage',
		messages: () => [],
		run: (store) => store.sendMessage('hello'),
		fallback: 'Unable to send message. Please try again.'
	},
	{
		name: 'editMessage',
		messages: () => turn('u1', 'earlier', 'a1', 'earlier reply'),
		run: (store) => store.editMessage('u1', 'edited'),
		fallback: 'Streaming interrupted.'
	},
	{
		name: 'rerollLastMessage',
		messages: () => turn('u1', 'earlier', 'a1', 'earlier reply'),
		run: (store) => store.rerollLastMessage(),
		fallback: 'Streaming interrupted.'
	}
];

describe('chat streaming flows', () => {
	beforeEach(() => {
		uiStore.reset();
		uiStore.setAffect({ label: 'neutral', confidence: 0, moodScore: 0 }, { force: true });
		installFakeRaf();
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		uiStore.reset();
	});

	describe('rerollLastMessage', () => {
		it('resets content and emotion, then streams tokens and adopts the server message ID', async () => {
			// The start event carries no emotion (the store then tags the reply neutral), so a
			// surviving 'calm' label, mood 1 or confidence 0.5 can only be left over from before.
			mockFetchStreaming(64, { tokens: SHORT_TOKENS });
			const store = newStore(turn('u1', 'earlier', 'a1', 'earlier reply'));
			let atFirstRead: ChatMessage | undefined;
			await onFirstRead(() => {
				atFirstRead = lastAssistant(store);
			});

			await store.rerollLastMessage();

			// Reset happened before any token or start event was read.
			expect(atFirstRead?.id).toBe('a1');
			expect(atFirstRead?.content).toBe('');
			expect(atFirstRead?.emotionLabel).toBeUndefined();
			expect(atFirstRead?.moodScore).toBeUndefined();
			expect(atFirstRead?.emotionConfidence).toBeUndefined();

			// Same slot is reused and takes the server ID once `done` arrives.
			expect(store.messages['conv-1']).toHaveLength(2);
			const assistant = lastAssistant(store);
			expect(assistant?.id).toBe('server-assistant-1');
			expect(assistant?.persisted).toBe(true);
			expect(assistant?.content).toBe(SHORT_REPLY);
			expect(assistant?.emotionLabel).toBe('neutral');
			expect(assistant?.moodScore).toBe(0);
			expect(assistant?.emotionConfidence).toBeUndefined();
			expect(lastRequestBody()).toMatchObject({
				conversationId: 'conv-1',
				message: 'earlier',
				reroll: true
			});
			expect(store.isRerolling).toBe(false);
			expect(store.isStreaming).toBe(false);
			expect(store.isThinking).toBe(false);
			expect(store.error).toBeNull();
		});
	});

	describe('editMessage', () => {
		it('truncates everything after the edited message, then streams the new reply', async () => {
			mockFetchStreaming(64, { tokens: SHORT_TOKENS });
			const store = newStore([
				...turn('u1', 'earlier', 'a1', 'earlier reply'),
				...turn('u2', 'later', 'a2', 'later reply')
			]);
			let atFirstRead: ChatMessage[] = [];
			await onFirstRead(() => {
				atFirstRead = [...(store.messages['conv-1'] ?? [])];
			});

			await store.editMessage('u1', 'edited');

			// Before streaming starts only the edited message remains.
			expect(atFirstRead.map((m) => m.id)).toEqual(['u1', expect.any(String)]);
			expect(atFirstRead[0].content).toBe('edited');
			expect(atFirstRead[1].role).toBe('assistant');
			expect(atFirstRead[1].content).toBe('');

			const messages = store.messages['conv-1'] ?? [];
			expect(messages.map((m) => m.id)).toEqual(['u1', 'server-assistant-1']);
			expect(messages[0].content).toBe('edited');
			expect(messages[1].content).toBe(SHORT_REPLY);
			expect(messages.some((m) => m.content.includes('later'))).toBe(false);
			expect(lastRequestBody()).toMatchObject({
				conversationId: 'conv-1',
				message: 'edited',
				editId: 'u1'
			});
			expect(store.isStreaming).toBe(false);
			expect(store.isThinking).toBe(false);
			expect(store.error).toBeNull();
		});
	});

	describe.each(FLOWS)('$name', ({ messages, run, fallback }) => {
		it('an error event sets chatStore.error and keeps the partial content', async () => {
			mockFetchStreaming(64, { tokens: SHORT_TOKENS, end: 'error' });
			const store = newStore(messages());

			await run(store);

			expect(store.error).toBe('Provider failed.');
			expect(lastAssistant(store)?.content).toBe(SHORT_REPLY);
			expect(store.isStreaming).toBe(false);
			expect(store.isThinking).toBe(false);
			expect(uiStore.activity).toBe('idle');
		});

		it('updates the conversation updatedAt and last emotion when the reply completes', async () => {
			mockFetchStreaming(64, { tokens: SHORT_TOKENS, emotion: ANXIOUS });
			const store = newStore(messages());

			await run(store);

			const conversation = store.conversations[0];
			expect(conversation.lastEmotionLabel).toBe('anxious');
			expect(conversation.lastMoodScore).toBe(-2);
			expect(Date.parse(conversation.updatedAt)).toBeGreaterThan(Date.parse(STALE));
		});

		it('throws an Error -> its message is shown', async () => {
			mockFetchReadRejecting(new Error('boom'));
			const store = newStore(messages());

			await run(store);

			expect(store.error).toBe('boom');
			expect(store.isStreaming).toBe(false);
			expect(store.isThinking).toBe(false);
			expect(uiStore.activity).toBe('idle');
		});

		it('throws a non-Error -> the flow fallback is shown', async () => {
			mockFetchReadRejecting('boom');
			const store = newStore(messages());

			await run(store);

			expect(store.error).toBe(fallback);
			expect(store.isStreaming).toBe(false);
			expect(store.isThinking).toBe(false);
			expect(uiStore.activity).toBe('idle');
		});
	});

	describe('usedMemories', () => {
		const MEMORIES = [{ id: 'm1', title: 'Likes tea', type: 'preference' }];
		const STALE_MEMORIES = [{ id: 'old', title: 'Stale', type: 'preference' }];

		// P4.2 deliberately changed P1.2's "send only" behavior: every flow now shows the
		// memories used for its own reply.
		it.each(FLOWS)(
			'$name replaces the previous memories with the start event ones',
			async ({ messages, run }) => {
				mockFetchStreaming(64, { tokens: SHORT_TOKENS, startExtras: { usedMemories: MEMORIES } });
				const store = newStore(messages());
				store.usedMemories = STALE_MEMORIES;

				await run(store);

				expect(store.usedMemories).toEqual(MEMORIES);
			}
		);

		it.each(FLOWS)(
			'$name clears the previous memories when the flow begins',
			async ({ messages, run }) => {
				mockFetchStreaming(64, { tokens: SHORT_TOKENS });
				const store = newStore(messages());
				store.usedMemories = STALE_MEMORIES;
				let atFirstRead: unknown;
				await onFirstRead(() => {
					atFirstRead = store.usedMemories;
				});

				await run(store);

				expect(atFirstRead).toEqual([]);
				expect(store.usedMemories).toEqual([]);
			}
		);

		it('drops malformed usedMemories entries', async () => {
			mockFetchStreaming(64, {
				tokens: SHORT_TOKENS,
				startExtras: { usedMemories: [...MEMORIES, { title: 'No id' }, 'junk', null] }
			});
			const store = newStore();

			await store.sendMessage('hello');

			expect(store.usedMemories).toEqual(MEMORIES);
		});
	});

	describe('interrupted replies', () => {
		it.each(FLOWS)(
			'$name: an error after tokens marks the reply interrupted and keeps its text',
			async ({ messages, run }) => {
				mockFetchStreaming(64, { tokens: SHORT_TOKENS, end: 'error' });
				const store = newStore(messages());

				await run(store);

				const assistant = lastAssistant(store);
				expect(assistant?.content).toBe(SHORT_REPLY);
				expect(assistant?.interrupted).toBe(true);
				expect(store.error).toBe('Provider failed.');
			}
		);

		it('a stream that ends early without done marks the reply interrupted', async () => {
			mockFetchStreaming(64, { tokens: SHORT_TOKENS, end: 'none' });
			const store = newStore();

			await store.sendMessage('hello');

			expect(lastAssistant(store)?.interrupted).toBe(true);
			expect(lastAssistant(store)?.content).toBe(SHORT_REPLY);
		});

		it('a reply with no text is not marked interrupted', async () => {
			mockFetchStreaming(64, { tokens: [], end: 'error' });
			const store = newStore();

			await store.sendMessage('hello');

			expect(lastAssistant(store)?.interrupted).toBeUndefined();
		});

		it.each(FLOWS)('$name: done never leaves interrupted set', async ({ messages, run }) => {
			mockFetchStreaming(64, { tokens: SHORT_TOKENS });
			const store = newStore(
				messages().map((m) => (m.role === 'assistant' ? { ...m, interrupted: true } : m))
			);

			await run(store);

			expect(assistants(store).at(-1)?.interrupted).toBeUndefined();
			expect(lastAssistant(store)?.id).toBe('server-assistant-1');
		});

		it('retry with a persisted user message rerolls the same reply', async () => {
			mockFetchStreaming(64, { tokens: SHORT_TOKENS });
			const [user, assistant] = turn('u1', 'earlier', 'a1', 'partial');
			const store = newStore([user, { ...assistant, persisted: false, interrupted: true }]);

			await store.retryInterrupted('a1');

			expect(globalThis.fetch).toHaveBeenCalledTimes(1);
			expect(lastRequestBody()).toMatchObject({
				conversationId: 'conv-1',
				message: 'earlier',
				reroll: true
			});
			const messages = store.messages['conv-1'] ?? [];
			expect(messages.map((m) => m.id)).toEqual(['u1', 'server-assistant-1']);
			expect(messages[1].content).toBe(SHORT_REPLY);
			expect(messages[1].interrupted).toBeUndefined();
		});

		it('retry without a persisted user message re-sends it and leaves one user message', async () => {
			mockFetchStreaming(64, { tokens: SHORT_TOKENS });
			const store = newStore([
				{
					id: 'local-user',
					role: 'user',
					content: 'hello there',
					doNotRemember: true,
					createdAt: STALE
				},
				{
					id: 'local-assistant',
					role: 'assistant',
					content: 'partial',
					interrupted: true,
					createdAt: STALE
				}
			]);

			await store.retryInterrupted('local-assistant');

			expect(globalThis.fetch).toHaveBeenCalledTimes(1);
			const body = lastRequestBody();
			expect(body).toMatchObject({
				conversationId: 'conv-1',
				message: 'hello there',
				doNotRemember: true
			});
			expect(body.reroll).toBeUndefined();
			const messages = store.messages['conv-1'] ?? [];
			expect(messages.filter((m) => m.role === 'user')).toHaveLength(1);
			expect(messages.map((m) => m.id)).toEqual(['u1', 'server-assistant-1']);
			expect(messages[1].content).toBe(SHORT_REPLY);
			expect(messages[1].interrupted).toBeUndefined();
		});

		it('retry ignores an assistant message that is not the last one', async () => {
			mockFetchStreaming(64, { tokens: SHORT_TOKENS });
			const store = newStore([
				...turn('u1', 'earlier', 'a1', 'partial'),
				...turn('u2', 'later', 'a2', 'later reply')
			]);

			await store.retryInterrupted('a1');

			expect(globalThis.fetch).not.toHaveBeenCalled();
		});

		it('banner retry resends the original attachments and co-viewer mode', async () => {
			mockFetchStreaming(64, { tokens: SHORT_TOKENS });
			vi.mocked(globalThis.fetch).mockResolvedValueOnce(rejected('Provider unavailable'));
			const store = newStore();

			await store.sendMessage('look at this', {
				doNotRemember: true,
				coViewerMode: 'reality_check',
				images: [SHOT],
				urlContext: LINK
			});
			expect(store.error).toBe('Provider unavailable');

			await store.retryLastMessage();

			expect(globalThis.fetch).toHaveBeenCalledTimes(2);
			expect(lastRequestBody()).toMatchObject({
				message: 'look at this',
				doNotRemember: true,
				coViewerMode: 'reality_check',
				images: [SHOT],
				urlContext: LINK
			});
		});

		it('retry of an unsaved send keeps its attachments and does not re-run onAccepted', async () => {
			mockFetchStreaming(64, { tokens: SHORT_TOKENS });
			vi.mocked(globalThis.fetch).mockResolvedValueOnce(rejected('Provider unavailable'));
			const onAccepted = vi.fn();
			const store = newStore();

			await store.sendMessage('look at this', {
				doNotRemember: true,
				coViewerMode: 'help_me_respond',
				images: [SHOT],
				onAccepted
			});
			store.messages['conv-1'] = [
				...(store.messages['conv-1'] ?? []),
				{
					id: 'local-assistant',
					role: 'assistant',
					content: 'partial',
					interrupted: true,
					createdAt: STALE
				}
			];

			await store.retryInterrupted('local-assistant');

			expect(lastRequestBody()).toMatchObject({
				message: 'look at this',
				doNotRemember: true,
				coViewerMode: 'help_me_respond',
				images: [SHOT]
			});
			expect(onAccepted).not.toHaveBeenCalled();
			const messages = store.messages['conv-1'] ?? [];
			expect(messages.filter((m) => m.role === 'user')).toHaveLength(1);
			expect(messages.at(-1)?.content).toBe(SHORT_REPLY);
		});
	});
});

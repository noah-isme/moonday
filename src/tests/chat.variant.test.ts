import { describe, it, expect, vi } from 'vitest';
import type { ChatVariantEvent, ChatVariantOptions } from '$lib/server/chat/variant';

// The start event is emitted before any provider, persistence or DB work, so every
// collaborator is stubbed and the generator is closed right after `start`.
vi.mock('$lib/server/ai/router', () => ({ aiRouter: { generateChat: vi.fn(), route: vi.fn() } }));
vi.mock('$lib/server/config', () => ({ getConfig: vi.fn() }));
vi.mock('$lib/server/conversations/summary', () => ({ refreshConversationSummary: vi.fn() }));
vi.mock('$lib/server/memory/extract', () => ({ extractMemories: vi.fn() }));
vi.mock('$lib/server/logging', () => ({ logError: vi.fn() }));
vi.mock('$lib/server/chat/lifecycle', () => ({
	closeAsyncIterator: vi.fn(),
	generateAndPersistConversationTitle: vi.fn(),
	isChatTurnCancelled: vi.fn(() => false),
	nextWithCancellation: vi.fn(),
	persistCompletedAssistantTurn: vi.fn(),
	throwIfCancelled: vi.fn()
}));
vi.mock('$lib/server/chat/turn', () => ({ classifyChatTurnError: vi.fn() }));

import { runChatVariant } from '$lib/server/chat/variant';

async function firstEvent(emotion: ChatVariantOptions['emotion']): Promise<ChatVariantEvent> {
	const generator = runChatVariant({
		conversationId: 'c1',
		conversationTitle: null,
		userMessageId: 'u1',
		userMessage: 'hi',
		emotion,
		usedMemories: [],
		chatMessages: [],
		historyRecords: [],
		temperature: 0.7,
		stream: true,
		enableWebSearch: false,
		executionContext: {} as ChatVariantOptions['executionContext'],
		reroll: true,
		shouldGenerateConversationTitle: false,
		memoryExtractionEnabled: false,
		transientContext: false,
		signal: new AbortController().signal
	});
	const first = await generator.next();
	await generator.return();
	if (first.done || !first.value) throw new Error('expected an event');
	return first.value;
}

describe('runChatVariant start event emotion', () => {
	it('carries confidence when the caller provides it', async () => {
		const start = await firstEvent({
			primaryEmotion: 'sad',
			moodScore: -0.4,
			confidence: 0.8,
			shouldStoreMemory: false
		});
		if (start.type !== 'start') throw new Error('expected start event');
		expect(start.emotion).toEqual({ primaryEmotion: 'sad', moodScore: -0.4, confidence: 0.8 });
	});

	it('omits confidence when not given (no server-invented default)', async () => {
		const start = await firstEvent({
			primaryEmotion: 'neutral',
			moodScore: 0,
			shouldStoreMemory: false
		});
		if (start.type !== 'start') throw new Error('expected start event');
		expect(start.emotion.confidence).toBeUndefined();
		expect(JSON.parse(JSON.stringify(start.emotion))).toEqual({
			primaryEmotion: 'neutral',
			moodScore: 0
		});
	});
});

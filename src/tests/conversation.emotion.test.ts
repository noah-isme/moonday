import { describe, expect, it } from 'vitest';
import { hydrateAssistantEmotions } from '$lib/server/conversations/emotion';

const base = {
	conversationId: 'conversation-1',
	emotionLabel: null,
	moodScore: null
};

describe('conversation emotion hydration', () => {
	it('restores old assistant metadata from the preceding user message', () => {
		const records = hydrateAssistantEmotions([
			{ ...base, role: 'assistant', content: 'Welcome' },
			{ ...base, role: 'user', content: 'I feel hopeful', emotionLabel: 'hopeful', moodScore: 3 },
			{ ...base, role: 'assistant', content: 'Let us explore that' }
		]);

		expect(records[0].emotionLabel).toBeNull();
		expect(records[2].emotionLabel).toBe('hopeful');
		expect(records[2].moodScore).toBe(3);
	});

	it('preserves emotion metadata already stored on an assistant response', () => {
		const records = hydrateAssistantEmotions([
			{ ...base, role: 'user', emotionLabel: 'sad', moodScore: -4 },
			{ ...base, role: 'assistant', emotionLabel: 'calm', moodScore: 2 }
		]);

		expect(records[1].emotionLabel).toBe('calm');
		expect(records[1].moodScore).toBe(2);
	});

	it('keeps emotion context isolated between conversations', () => {
		const records = hydrateAssistantEmotions([
			{ ...base, role: 'user', emotionLabel: 'anxious', moodScore: -3 },
			{ ...base, conversationId: 'conversation-2', role: 'assistant' }
		]);

		expect(records[1].emotionLabel).toBeNull();
	});
});

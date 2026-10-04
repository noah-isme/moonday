import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOODS, MoodStore } from '$lib/stores/mood.svelte';
import { uiStore } from '$lib/stores/ui.svelte';
import { emotionHex } from '$lib/emotion/palette';

describe('MoodStore check-in drives the moon', () => {
	beforeEach(() => {
		uiStore.reset();
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
	});

	afterEach(() => {
		vi.restoreAllMocks();
		uiStore.reset();
	});

	it('gives every mood its palette hex', () => {
		for (const mood of MOODS) expect(mood.hex).toBe(emotionHex(mood.label));
	});

	it('forces the checked-in emotion onto the moon, bypassing the hold', async () => {
		uiStore.setAffect({ label: 'anxious', confidence: 0.8, moodScore: -2 });
		const store = new MoodStore();
		store.selectMood('happy');

		await store.submitCheckIn();

		expect(uiStore.affect.label).toBe('happy');
		expect(uiStore.affect.confidence).toBe(1);
		expect(uiStore.affect.moodScore).toBe(4);
	});

	it('ignores labels outside the emotion palette', async () => {
		const store = new MoodStore();
		store.currentCheckIn.moodLabel = 'ecstatic';

		await store.submitCheckIn();

		expect(uiStore.affect.label).toBe('neutral');
		expect(store.logs).toHaveLength(1);
	});
});

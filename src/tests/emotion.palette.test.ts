import { describe, expect, it } from 'vitest';
import {
	EMOTION_LABELS,
	EMOTION_PALETTE,
	UNKNOWN_CONFIDENCE,
	emotionDisplay,
	emotionHex,
	emotionTagCopy,
	isEmotionLabel
} from '$lib/emotion/palette';
import { EMOTIONS } from '../lib/server/emotion/classify';

describe('emotion palette', () => {
	it('has all 12 labels with display, hex and response', () => {
		expect(EMOTION_LABELS).toHaveLength(12);
		for (const label of EMOTION_LABELS) {
			const entry = EMOTION_PALETTE[label];
			expect(entry.display.length).toBeGreaterThan(0);
			expect(entry.response.length).toBeGreaterThan(0);
			expect(entry.hex).toMatch(/^#[0-9a-f]{6}$/i);
		}
	});

	it('keeps classify EMOTIONS in sync with the palette labels', () => {
		expect([...EMOTIONS]).toEqual([...EMOTION_LABELS]);
	});

	it('exposes helpers', () => {
		expect(emotionHex('calm')).toBe('#5ec8b8');
		expect(emotionDisplay('anxious')).toBe('Anxious');
		expect(isEmotionLabel('sad')).toBe(true);
		expect(isEmotionLabel('nope')).toBe(false);
		expect(isEmotionLabel(undefined)).toBe(false);
		expect(UNKNOWN_CONFIDENCE).toBe(0.6);
	});

	it('tag copy is hedged, lowercased, and never diagnostic', () => {
		expect(emotionTagCopy('anxious')).toBe('You might be feeling anxious');
		expect(emotionTagCopy('neutral')).toBeNull();
		for (const label of EMOTION_LABELS) {
			const copy = emotionTagCopy(label);
			if (copy) expect(copy.toLowerCase()).not.toContain('diagnos');
		}
	});
});

import { describe, expect, it } from 'vitest';
import {
	DEFAULT_FORMALITY,
	DEFAULT_TONE,
	FORMALITY_OPTIONS,
	TONE_OPTIONS,
	normalizeFormality,
	normalizeTone
} from '$lib/settings/communicationStyle';

describe('communication style normalisation', () => {
	it('keeps every option value as-is', () => {
		for (const option of TONE_OPTIONS) expect(normalizeTone(option)).toBe(option);
		for (const option of FORMALITY_OPTIONS) expect(normalizeFormality(option)).toBe(option);
	});

	it('maps the lowercase server seed values to option values', () => {
		expect(normalizeTone('straightforward')).toBe('Straightforward');
		expect(normalizeFormality('to-the-point')).toBe('To-the-point');
	});

	it('is case- and punctuation-insensitive', () => {
		expect(normalizeTone('ANALYTICAL')).toBe('Analytical');
		expect(normalizeTone('sarcastic/roasting')).toBe('Sarcastic / Roasting');
		expect(normalizeFormality('casual / gen z')).toBe('Casual / Gen Z');
		expect(normalizeFormality('To The Point')).toBe('To-the-point');
	});

	it('resolves aliases', () => {
		expect(normalizeTone('sarcastic')).toBe('Sarcastic / Roasting');
		expect(normalizeTone('warm')).toBe('Empathetic');
		expect(normalizeFormality('casual')).toBe('Casual / Gen Z');
		expect(normalizeFormality('formal')).toBe('Professional');
	});

	it('falls back to the defaults for unknown or missing values', () => {
		expect(normalizeTone('whimsical')).toBe(DEFAULT_TONE);
		expect(normalizeTone(undefined)).toBe(DEFAULT_TONE);
		expect(normalizeTone(42)).toBe(DEFAULT_TONE);
		expect(normalizeFormality('')).toBe(DEFAULT_FORMALITY);
		expect(normalizeFormality(null)).toBe(DEFAULT_FORMALITY);
	});

	it('defaults are themselves valid options', () => {
		expect(TONE_OPTIONS).toContain(DEFAULT_TONE);
		expect(FORMALITY_OPTIONS).toContain(DEFAULT_FORMALITY);
	});
});

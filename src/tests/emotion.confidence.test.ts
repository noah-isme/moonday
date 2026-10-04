import { describe, it, expect } from 'vitest';
import { toStoredConfidence } from '$lib/server/emotion/confidence';

describe('toStoredConfidence', () => {
	it('keeps in-range numbers', () => {
		expect(toStoredConfidence(0)).toBe(0);
		expect(toStoredConfidence(0.42)).toBe(0.42);
		expect(toStoredConfidence(1)).toBe(1);
	});

	it('clamps out-of-range numbers to [0, 1]', () => {
		expect(toStoredConfidence(7)).toBe(1);
		expect(toStoredConfidence(-0.3)).toBe(0);
	});

	it('drops non-finite and non-numeric values', () => {
		for (const value of [NaN, Infinity, -Infinity, '0.7', null, undefined, {}, true]) {
			expect(toStoredConfidence(value)).toBeNull();
		}
	});
});

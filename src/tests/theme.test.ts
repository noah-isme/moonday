import { describe, expect, it } from 'vitest';
import { applyTheme, readStoredThemePreference, resolveTheme } from '$lib/theme/theme';

const storageOf = (value: string | null) => ({ getItem: () => value });

describe('resolveTheme', () => {
	it('honours explicit preferences regardless of the system', () => {
		expect(resolveTheme('dark', true)).toBe('dark');
		expect(resolveTheme('light', false)).toBe('light');
	});

	it('follows the system when the preference is system', () => {
		expect(resolveTheme('system', true)).toBe('light');
		expect(resolveTheme('system', false)).toBe('dark');
	});
});

describe('applyTheme', () => {
	it('sets data-theme on the document element', () => {
		const doc = {
			documentElement: { dataset: {} as Record<string, string> }
		} as unknown as Document;
		applyTheme(doc, 'light');
		expect(doc.documentElement.dataset.theme).toBe('light');
		applyTheme(doc, 'dark');
		expect(doc.documentElement.dataset.theme).toBe('dark');
	});
});

describe('readStoredThemePreference', () => {
	it('reads a stored theme', () => {
		expect(readStoredThemePreference(storageOf('{"theme":"light"}'))).toBe('light');
		expect(readStoredThemePreference(storageOf('{"theme":"system"}'))).toBe('system');
	});

	it('defaults to dark for empty storage (post clearAllData state)', () => {
		expect(readStoredThemePreference(storageOf(null))).toBe('dark');
		expect(readStoredThemePreference(null)).toBe('dark');
	});

	it('defaults to dark for bad JSON, wrong shapes and unknown values', () => {
		expect(readStoredThemePreference(storageOf('{nope'))).toBe('dark');
		expect(readStoredThemePreference(storageOf('[]'))).toBe('dark');
		expect(readStoredThemePreference(storageOf('"light"'))).toBe('dark');
		expect(readStoredThemePreference(storageOf('{"theme":"purple"}'))).toBe('dark');
	});

	it('defaults to dark when storage throws', () => {
		const throwing = {
			getItem: () => {
				throw new Error('blocked');
			}
		};
		expect(readStoredThemePreference(throwing)).toBe('dark');
	});
});

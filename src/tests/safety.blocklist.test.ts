import { describe, expect, it } from 'vitest';
import { DIAGNOSTIC_CLAIM_PATTERNS, matchesDiagnosticLanguage } from '$lib/safety/blocklist';

describe('matchesDiagnosticLanguage', () => {
	it.each(['you have depression', 'You were diagnosed with anxiety', 'these are symptoms of PTSD'])(
		'flags the diagnostic claim %j',
		(text) => {
			expect(matchesDiagnosticLanguage(text)).not.toBeNull();
		}
	);

	it.each([
		'not a diagnosis',
		'MOONDAY does not diagnose',
		'a pattern, not a diagnosis',
		'you seem tired this week'
	])('lets %j through', (text) => {
		expect(matchesDiagnosticLanguage(text)).toBeNull();
	});

	it('returns the matched fragment', () => {
		expect(matchesDiagnosticLanguage('Honestly, this sounds like anxiety to me.')).toBe(
			'this sounds like anxiety'
		);
	});

	it('returns null for empty input', () => {
		expect(matchesDiagnosticLanguage('')).toBeNull();
	});

	it('uses only case-insensitive, non-global patterns (no lastIndex state)', () => {
		for (const pattern of DIAGNOSTIC_CLAIM_PATTERNS) {
			expect(pattern.flags).toContain('i');
			expect(pattern.flags).not.toContain('g');
		}
	});
});

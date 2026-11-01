import { describe, expect, it } from 'vitest';
import { ONBOARDING_STEPS, allOnboardingCopy } from '$lib/onboarding/copy';
import { matchesDiagnosticLanguage } from '$lib/safety/blocklist';

describe('onboarding copy', () => {
	it('has the three steps in order', () => {
		expect(ONBOARDING_STEPS.map((step) => step.id)).toEqual(['about', 'memory', 'setup']);
	});

	it.each(ONBOARDING_STEPS.map((step) => [step.id, step] as const))(
		'step %s makes no diagnostic claim',
		(_id, step) => {
			expect(matchesDiagnosticLanguage([step.title, ...step.paragraphs].join(' '))).toBeNull();
		}
	);

	it('no individual string makes a diagnostic claim', () => {
		for (const text of allOnboardingCopy()) {
			expect(matchesDiagnosticLanguage(text)).toBeNull();
		}
	});

	it('says what MOONDAY is not and points to local emergency services', () => {
		const about = ONBOARDING_STEPS[0].paragraphs.join(' ');
		expect(about).toMatch(/not therapy/i);
		expect(about).toMatch(/does not diagnose/i);
		expect(about).toMatch(/local emergency services/i);
	});
});

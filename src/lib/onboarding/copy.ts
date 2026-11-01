/**
 * Welcome-tour copy. Kept as data so `src/tests/onboarding.copy.test.ts` can
 * check every step with `matchesDiagnosticLanguage`: MOONDAY describes itself,
 * it never diagnoses.
 */
export interface OnboardingStep {
	id: 'about' | 'memory' | 'setup';
	title: string;
	paragraphs: string[];
}

export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
	{
		id: 'about',
		title: 'MOONDAY is a personal emotional navigator',
		paragraphs: [
			'MOONDAY helps you notice how you feel, reflect on your days, and find a gentle next step.',
			'It is not therapy and it does not diagnose anything. It cannot replace a counselor, doctor, or anyone you trust for support.',
			'If you are ever in danger or need urgent help, contact your local emergency services right away.'
		]
	},
	{
		id: 'memory',
		title: 'Memory works by suggestion',
		paragraphs: [
			'While you chat, MOONDAY may suggest something worth remembering.',
			'Nothing is saved until you approve it. Anything you keep can be edited or forgotten later.'
		]
	},
	{
		id: 'setup',
		title: 'Set up',
		paragraphs: ['Both of these are optional, and you can change them later in Settings.']
	}
];

export const ONBOARDING_MEMORIES_LINK_LABEL = 'Open the Memories page';
export const ONBOARDING_EMERGENCY_LABEL = 'Local emergency number (optional)';
export const ONBOARDING_EMERGENCY_HINT =
	'Shown on the support card if MOONDAY notices you might be in danger. Leave it empty to show general wording.';

/** Every user-visible string of the tour, for the tone check. */
export function allOnboardingCopy(): string[] {
	return [
		...ONBOARDING_STEPS.flatMap((step) => [step.title, ...step.paragraphs]),
		ONBOARDING_MEMORIES_LINK_LABEL,
		ONBOARDING_EMERGENCY_LABEL,
		ONBOARDING_EMERGENCY_HINT
	];
}

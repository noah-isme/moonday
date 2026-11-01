/**
 * Diagnostic-claim guard shared by onboarding copy, deterministic emotion
 * summaries and the post-check on AI-written narratives.
 *
 * MOONDAY never diagnoses. These patterns match *claims* ("you have depression",
 * "diagnosed with", "symptoms of PTSD"), not the vocabulary alone, so honest
 * disclaimers such as "not a diagnosis" or "MOONDAY does not diagnose" pass.
 */
export const DIAGNOSTIC_CLAIM_PATTERNS: RegExp[] = [
	/\bdiagnosed with\b/i,
	/\bsymptoms? of\b/i,
	/\byou (have|are suffering from|are showing signs of|might have)\s+(depression|anxiety|bipolar|ptsd|ocd|adhd|a (mental|mood|personality) disorder|burnout syndrome)\b/i,
	/\b(clinical(ly)?|disorder)\b.*\b(you|your)\b/i,
	/\bthis (is|looks like|sounds like)\s+(depression|anxiety|bipolar|ptsd|ocd|adhd)\b/i
];

/**
 * Returns the first matched fragment when `text` makes a diagnostic claim,
 * otherwise `null`. Pure; never throws.
 */
export function matchesDiagnosticLanguage(text: string): string | null {
	if (typeof text !== 'string' || !text) return null;
	for (const pattern of DIAGNOSTIC_CLAIM_PATTERNS) {
		const match = pattern.exec(text);
		if (match) return match[0];
	}
	return null;
}

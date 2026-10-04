/**
 * Tone and formality option values for the settings form.
 *
 * Stored profiles hold these as free-form strings: the form writes the
 * capitalised option values below, while older seeds wrote lowercase ids such
 * as `straightforward` / `to-the-point`. Reading normalises any of those to an
 * option value so the selects never render blank. Client-safe, no imports.
 */

export const TONE_OPTIONS = [
	'Straightforward',
	'Sarcastic / Roasting',
	'Empathetic',
	'Analytical'
] as const;

export const FORMALITY_OPTIONS = ['Casual / Gen Z', 'Professional', 'To-the-point'] as const;

export type ToneOption = (typeof TONE_OPTIONS)[number];
export type FormalityOption = (typeof FORMALITY_OPTIONS)[number];

export const DEFAULT_TONE: ToneOption = 'Empathetic';
export const DEFAULT_FORMALITY: FormalityOption = 'Casual / Gen Z';

/** Lowercase, alphanumerics only: "To-the-point" and "to the point" both become "tothepoint". */
function key(value: string): string {
	return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const TONE_ALIASES: Record<string, ToneOption> = {
	straightforward: 'Straightforward',
	direct: 'Straightforward',
	sarcasticroasting: 'Sarcastic / Roasting',
	sarcastic: 'Sarcastic / Roasting',
	roasting: 'Sarcastic / Roasting',
	empathetic: 'Empathetic',
	warm: 'Empathetic',
	supportive: 'Empathetic',
	analytical: 'Analytical',
	logical: 'Analytical'
};

const FORMALITY_ALIASES: Record<string, FormalityOption> = {
	casualgenz: 'Casual / Gen Z',
	casual: 'Casual / Gen Z',
	genz: 'Casual / Gen Z',
	professional: 'Professional',
	formal: 'Professional',
	tothepoint: 'To-the-point',
	concise: 'To-the-point',
	brief: 'To-the-point'
};

/** Maps any stored tone (any case, alias) to an option value; unknown or missing → default. */
export function normalizeTone(value: unknown): ToneOption {
	if (typeof value !== 'string') return DEFAULT_TONE;
	return TONE_ALIASES[key(value)] ?? DEFAULT_TONE;
}

/** Maps any stored formality (any case, alias) to an option value; unknown or missing → default. */
export function normalizeFormality(value: unknown): FormalityOption {
	if (typeof value !== 'string') return DEFAULT_FORMALITY;
	return FORMALITY_ALIASES[key(value)] ?? DEFAULT_FORMALITY;
}

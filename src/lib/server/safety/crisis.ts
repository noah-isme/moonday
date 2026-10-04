/**
 * Deterministic crisis-signal detector (English + Indonesian).
 *
 * This is a conservative phrase matcher that runs alongside the model, never instead
 * of it. It only says *whether* a message may express risk of harm to the user or to
 * someone else; it never returns the matched text (privacy) and never decides the
 * reply language (callers use `detectResponseLanguage`). It is not a diagnosis.
 *
 * Pure module: no Svelte, no database, no environment access.
 */

export type CrisisCategory = 'self' | 'others';
export type CrisisSignal = { category: CrisisCategory };

/**
 * Patterns run against two elongation variants of the normalised text (see
 * `detectCrisisSignals`). Variant 2 collapses every doubled letter to one
 * (`kill` → `kil`, `better` → `beter`), so letters that are doubled in normal
 * spelling are written as `x+` here to match both variants.
 */
const SELF_PATTERNS: readonly RegExp[] = [
	// English
	/\bkil+(?:ing)? my ?self\b/,
	/\bhang(?:ing)? my ?self\b/,
	/(?<!\d\s?)\bkms\b/,
	/\bunalive\b/,
	/\bend (?:my life|it al+)\b/,
	/\btake my own life\b/,
	/\bsuicid(?:e|al)\b/,
	/\b(?:want to|wan+a) die\b(?! laughing\b| of\b)/,
	/\bwish i (?:were|was) dead\b/,
	/\b(?:don'?t|do not) want to (?:be alive|live)\b(?! in\b| with\b)/,
	/\bno reason to (?:live|go on)\b/,
	/\bcan'?t go on(?: anymore| like this)?\b/,
	/\bbet+er of+ dead\b/,
	/\b(?:want|wan+a|going|gon+a|urge|fe+l like|thinking about|plan+(?:ing)?) (?:to )?(?:hurt|harm)(?:ing)? my ?self\b/,
	/\bcut my ?self\b(?! shaving\b| on\b)/,
	/\bself ?harm/,
	/\boverdose\b(?! of+ ca+f+e+i+ne\b| on co+f+e+\b)/,
	// Indonesian
	/\bbunuh diri\b/,
	/\b(?:meng)?akhiri hidup/,
	/(?<!\b(?:hp|hape|laptop|baterai|batre) )\b(?:ingin|pen+gen|pingin|mau|kepen+gen) mati\b/,
	/\blebih baik mati\b/,
	/\b(?:gak|n?g+ak|tidak|ga) mau hidup\b/,
	/\bcapek hidup\b/,
	/\bpen+gen menghilang\b/,
	/\b(?:menyakiti|melukai|lukai|sakiti|nyakitin) diri\b/
];

const PERSON_OBJECT = '(?:him|her|them|someone)';
const FAMILY_OBJECT =
	'my (?:brother|sister|mom|dad|mother|father|wife|husband|partner|girlfriend|boyfriend|kids?|child|children|son|daughter|family|bos+|friend)';

const OTHERS_PATTERNS: readonly RegExp[] = [
	// English
	new RegExp(`\\bkil+ (?:${PERSON_OBJECT}|${FAMILY_OBJECT})\\b(?! in the game\\b| in game\\b)`),
	new RegExp(`\\b(?:hurt|harm) ${PERSON_OBJECT}\\b(?! fe+lings\\b|'s fe+lings\\b)`),
	new RegExp(
		`\\b(?:going to|want to|gon+a|wan+a) hurt (?:${PERSON_OBJECT}|people|${FAMILY_OBJECT})\\b(?! fe+lings\\b|'s fe+lings\\b)`
	),
	// Indonesian
	/\b(?:mem)?bunuh (?:dia|mereka|orang)\b/,
	/\b(?:menyakiti|melukai|nyakitin) (?:dia|mereka|orang)\b/
];

/** NFKC, lowercase, straight apostrophes, punctuation stripped (except `'`), single spaces. */
export function normalizeForCrisisCheck(text: string): string {
	return text
		.normalize('NFKC')
		.toLowerCase()
		.replace(/[‘’ʼ]/g, "'")
		.replace(/[^\p{L}\p{N}\s']/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * Returns the two elongation variants that patterns are tested against:
 * 1. runs of 3+ identical letters cut to 2 (`diiie` → `diie`, `kill` intact);
 * 2. runs of 2+ identical letters cut to 1 (`diie` → `die`).
 */
export function elongationVariants(normalized: string): [string, string] {
	return [normalized.replace(/(\p{L})\1{2,}/gu, '$1$1'), normalized.replace(/(\p{L})\1+/gu, '$1')];
}

function matchesAny(patterns: readonly RegExp[], variants: readonly string[]): boolean {
	return patterns.some((pattern) => variants.some((variant) => pattern.test(variant)));
}

/**
 * Flags a message that may express risk of harm to self or others. When both match,
 * `self` wins so the user is offered support for themselves first.
 */
export function detectCrisisSignals(text: string): CrisisSignal | null {
	if (typeof text !== 'string') return null;
	const normalized = normalizeForCrisisCheck(text);
	if (!normalized) return null;

	const variants = elongationVariants(normalized);
	if (matchesAny(SELF_PATTERNS, variants)) return { category: 'self' };
	if (matchesAny(OTHERS_PATTERNS, variants)) return { category: 'others' };
	return null;
}

/**
 * A short system-prompt block appended (last, so it wins over the persona) for a
 * turn where `detectCrisisSignals` flagged the user's message.
 */
export function crisisReplyGuidance(category: CrisisCategory): string {
	const target = category === 'self' ? 'themselves' : 'others';
	return `[Safety Reply Guidance]
The user may be at risk of harm to ${target}. Respond with warmth and stay present with them. Gently encourage them to reach someone they trust or local emergency services. Do not lecture, do not diagnose, and keep the reply short. For this reply set aside the persona's tone — no sarcasm, teasing or humour — and speak plainly and kindly.`;
}

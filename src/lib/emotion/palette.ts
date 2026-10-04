/**
 * Shared emotion palette. Client-safe: no server imports.
 * Single source of truth for the 12 emotion labels, their colours and
 * the moon's "response" phrase.
 */

export const EMOTION_LABELS = [
	'calm',
	'happy',
	'hopeful',
	'tired',
	'confused',
	'anxious',
	'sad',
	'angry',
	'overwhelmed',
	'lonely',
	'motivated',
	'neutral'
] as const;

export type EmotionLabel = (typeof EMOTION_LABELS)[number];

/** Confidence assumed when the server or a stored message carries none. */
export const UNKNOWN_CONFIDENCE = 0.6;

export const EMOTION_PALETTE: Record<
	EmotionLabel,
	{ display: string; hex: string; response: string }
> = {
	neutral: { display: 'Neutral', hex: '#c9d6d2', response: 'Present' },
	calm: { display: 'Calm', hex: '#5ec8b8', response: 'Settles in' },
	happy: { display: 'Happy', hex: '#f6c453', response: 'Shares the light' },
	hopeful: { display: 'Hopeful', hex: '#f4a98a', response: 'Looks up with you' },
	tired: { display: 'Tired', hex: '#8c8fb8', response: 'Dims the lights' },
	confused: { display: 'Confused', hex: '#b79cf2', response: 'Tilts its head' },
	anxious: { display: 'Anxious', hex: '#6fb7e8', response: 'Breathes slowly with you' },
	sad: { display: 'Sad', hex: '#7e9bd6', response: 'Stays close and soft' },
	angry: { display: 'Angry', hex: '#e07a5f', response: 'Holds steady' },
	overwhelmed: { display: 'Overwhelmed', hex: '#9a8fd1', response: 'Makes the world smaller' },
	lonely: { display: 'Lonely', hex: '#e89bb0', response: 'Leans in' },
	motivated: { display: 'Motivated', hex: '#4fe0a6', response: 'Lights up' }
};

export function isEmotionLabel(value: unknown): value is EmotionLabel {
	return typeof value === 'string' && (EMOTION_LABELS as readonly string[]).includes(value);
}

export function emotionHex(label: EmotionLabel): string {
	return EMOTION_PALETTE[label].hex;
}

export function emotionDisplay(label: EmotionLabel): string {
	return EMOTION_PALETTE[label].display;
}

/** Hedged, non-diagnostic tag copy. Null for neutral (nothing to show). */
export function emotionTagCopy(label: EmotionLabel): string | null {
	if (label === 'neutral') return null;
	return `You might be feeling ${EMOTION_PALETTE[label].display.toLowerCase()}`;
}

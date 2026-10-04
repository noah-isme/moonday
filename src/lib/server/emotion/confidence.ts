/**
 * Normalises a classifier confidence before it is persisted to
 * `messages.emotion_confidence` (a nullable `real`). The classifier only
 * guards against NaN, so a model can still return a string, Infinity, or an
 * out-of-range number; none of those may make Postgres reject the update and
 * fail the chat turn. Non-finite or non-numeric values become `null`; numbers
 * are clamped to [0, 1].
 */
export function toStoredConfidence(confidence: unknown): number | null {
	return typeof confidence === 'number' && Number.isFinite(confidence)
		? Math.min(1, Math.max(0, confidence))
		: null;
}

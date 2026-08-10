type EmotionMessage = {
	conversationId: string;
	role: string;
	emotionLabel: string | null;
	moodScore: number | null;
};

/**
 * Older assistant rows were stored without the reflected user emotion. Rehydrate
 * those rows from the preceding user message so existing history remains useful.
 */
export function hydrateAssistantEmotions<T extends EmotionMessage>(records: T[]): T[] {
	const latestUserEmotion = new Map<
		string,
		{ emotionLabel: string | null; moodScore: number | null }
	>();

	return records.map((record) => {
		if (record.role === 'user') {
			latestUserEmotion.set(record.conversationId, {
				emotionLabel: record.emotionLabel,
				moodScore: record.moodScore
			});
			return record;
		}

		if (record.role !== 'assistant') return record;
		const reflected = latestUserEmotion.get(record.conversationId);
		if (!reflected) return record;

		return {
			...record,
			emotionLabel: record.emotionLabel ?? reflected.emotionLabel,
			moodScore: record.moodScore ?? reflected.moodScore
		};
	});
}

import { getMoodLogsInDateRange } from '$lib/server/db/queries/mood';
import { getUserMessageEmotionsInRange } from '$lib/server/db/queries/messages';
import {
	previousWeekStart,
	summarizeEmotionWeek,
	type EmotionWeekSummary
} from '$lib/server/emotion/summarize';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Loads two weeks of mood check-ins and user-message emotions (bounded to the
 * previous week's Monday through the end of `weekStart`'s week) and returns
 * the deterministic summary. Nothing is persisted.
 */
export async function loadEmotionWeekSummary(
	userId: string,
	weekStart: string
): Promise<EmotionWeekSummary> {
	const previous = previousWeekStart(weekStart);
	const rangeStart = new Date(`${previous}T00:00:00.000Z`);
	const currentStart = new Date(`${weekStart}T00:00:00.000Z`);
	const rangeEnd = new Date(currentStart.getTime() + WEEK_MS);

	const [moodRows, messageEmotions] = await Promise.all([
		// getMoodLogsInDateRange is inclusive of its end; stop 1 ms before next Monday.
		getMoodLogsInDateRange(userId, rangeStart, new Date(rangeEnd.getTime() - 1)),
		getUserMessageEmotionsInRange(userId, rangeStart, rangeEnd)
	]);
	const moodLogs = moodRows.map((row) => ({
		createdAt: row.createdAt,
		moodScore: row.moodScore,
		moodLabel: row.moodLabel
	}));
	const isCurrent = (row: { createdAt: Date }) => row.createdAt >= currentStart;

	return summarizeEmotionWeek({
		weekStart,
		moodLogs: moodLogs.filter(isCurrent),
		messageEmotions: messageEmotions.filter(isCurrent),
		previous: {
			moodLogs: moodLogs.filter((row) => !isCurrent(row)),
			messageEmotions: messageEmotions.filter((row) => !isCurrent(row))
		}
	});
}

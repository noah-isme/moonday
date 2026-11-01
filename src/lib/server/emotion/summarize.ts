/**
 * Pure weekly emotion summary: mood check-ins plus the emotion tone of the
 * user's own chat messages, compared with the previous week.
 *
 * Recomputed on request and never persisted (unlike `buildWeeklyDraft`).
 * Week boundaries are UTC Monday-to-Sunday, matching `startOfWeek`.
 */
import { buildEmotionNarrative } from './narrative';

export type SummaryMoodLog = { createdAt: Date; moodScore: number; moodLabel?: string | null };
export type SummaryMessageEmotion = {
	createdAt: Date;
	emotionLabel: string;
	moodScore: number | null;
};
export type EmotionWeekSource = {
	moodLogs: SummaryMoodLog[];
	messageEmotions: SummaryMessageEmotion[];
};

export type SummarizeEmotionWeekInput = EmotionWeekSource & {
	weekStart: string;
	previous?: EmotionWeekSource;
};

export type EmotionWeekSummary = {
	weekStart: string;
	sampleSize: { moods: number; messages: number };
	averageMood: number | null;
	previousAverageMood: number | null;
	delta: number | null;
	dailyAverages: { date: string; average: number | null }[];
	topEmotions: { label: string; count: number; share: number }[];
	notableShifts: { date: string; from: number; to: number; change: number }[];
	narrative: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** A day-to-day change of at least this much (on the -5..5 scale) is "notable". */
export const NOTABLE_SHIFT = 2;
const MAX_TOP_EMOTIONS = 3;

function round1(value: number) {
	return Math.round(value * 10) / 10;
}

function average(values: number[]) {
	return values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
}

function weekRange(weekStart: string) {
	const start = new Date(`${weekStart}T00:00:00.000Z`).getTime();
	return { start, end: start + 7 * DAY_MS };
}

function inRange(date: Date, range: { start: number; end: number }) {
	const time = date.getTime();
	return time >= range.start && time < range.end;
}

function scoredPoints(source: EmotionWeekSource, range: { start: number; end: number }) {
	const moods = source.moodLogs.filter((log) => inRange(log.createdAt, range));
	const messages = source.messageEmotions.filter((message) => inRange(message.createdAt, range));
	const scores = [
		...moods.map((log) => ({ createdAt: log.createdAt, score: log.moodScore })),
		...messages.flatMap((message) =>
			message.moodScore === null ? [] : [{ createdAt: message.createdAt, score: message.moodScore }]
		)
	];
	return { moods, messages, scores };
}

/** The Monday a week before `weekStart` (UTC, `YYYY-MM-DD`). */
export function previousWeekStart(weekStart: string) {
	return new Date(weekRange(weekStart).start - 7 * DAY_MS).toISOString().slice(0, 10);
}

export function summarizeEmotionWeek(input: SummarizeEmotionWeekInput): EmotionWeekSummary {
	const range = weekRange(input.weekStart);
	const current = scoredPoints(input, range);

	const rawAverage = average(current.scores.map((point) => point.score));
	const previousRange = weekRange(previousWeekStart(input.weekStart));
	const rawPrevious = input.previous
		? average(scoredPoints(input.previous, previousRange).scores.map((point) => point.score))
		: null;

	const averageMood = rawAverage === null ? null : round1(rawAverage);
	const previousAverageMood = rawPrevious === null ? null : round1(rawPrevious);
	const delta =
		rawAverage === null || rawPrevious === null ? null : round1(rawAverage - rawPrevious);

	const dailyAverages = Array.from({ length: 7 }, (_, index) => {
		const dayStart = range.start + index * DAY_MS;
		const day = { start: dayStart, end: dayStart + DAY_MS };
		const dayAverage = average(
			current.scores.filter((point) => inRange(point.createdAt, day)).map((point) => point.score)
		);
		return {
			date: new Date(dayStart).toISOString().slice(0, 10),
			average: dayAverage === null ? null : round1(dayAverage)
		};
	});

	const counts = new Map<string, number>();
	for (const label of [
		...current.moods.flatMap((log) => (log.moodLabel ? [log.moodLabel] : [])),
		...current.messages.map((message) => message.emotionLabel)
	]) {
		counts.set(label, (counts.get(label) ?? 0) + 1);
	}
	const labelTotal = [...counts.values()].reduce((total, count) => total + count, 0);
	const topEmotions = [...counts.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, MAX_TOP_EMOTIONS)
		.map(([label, count]) => ({
			label,
			count,
			share: Math.round((count / labelTotal) * 100) / 100
		}));

	const notableShifts: EmotionWeekSummary['notableShifts'] = [];
	const loggedDays = dailyAverages.filter(
		(day): day is { date: string; average: number } => day.average !== null
	);
	for (let index = 1; index < loggedDays.length; index++) {
		const from = loggedDays[index - 1].average;
		const to = loggedDays[index].average;
		const change = round1(to - from);
		if (Math.abs(change) >= NOTABLE_SHIFT) {
			notableShifts.push({ date: loggedDays[index].date, from, to, change });
		}
	}

	const summary = {
		weekStart: input.weekStart,
		sampleSize: { moods: current.moods.length, messages: current.messages.length },
		averageMood,
		previousAverageMood,
		delta,
		dailyAverages,
		topEmotions,
		notableShifts
	};
	return {
		...summary,
		narrative: buildEmotionNarrative({
			...summary,
			dataPoints: current.moods.length + current.messages.length
		})
	};
}

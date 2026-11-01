/**
 * Deterministic, tentative narrative templates for the weekly emotion summary.
 *
 * Pure. The wording describes patterns in what the user logged, never what the
 * user "has": every template must pass `matchesDiagnosticLanguage`
 * (asserted in `src/tests/emotion.summarize.test.ts`).
 */

export const SPARSE_NARRATIVE = 'Not enough check-ins this week to say much yet.';

/** Fewer data points than this takes the sparse branch. */
export const MIN_NARRATIVE_POINTS = 3;

export type NarrativeInput = {
	dataPoints: number;
	averageMood: number | null;
	delta: number | null;
	topEmotions: { label: string; count: number; share: number }[];
	notableShifts: { date: string; from: number; to: number; change: number }[];
};

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Weekday name of a `YYYY-MM-DD` date, read in UTC like `startOfWeek`. */
export function weekdayName(date: string): string {
	return WEEKDAYS[new Date(`${date}T00:00:00.000Z`).getUTCDay()] ?? date;
}

function joinLabels(labels: string[]): string {
	if (labels.length <= 1) return labels[0] ?? '';
	return `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`;
}

function toneOf(average: number): string {
	if (average >= 1.5) return 'on the lighter side';
	if (average <= -1.5) return 'on the heavier side';
	return 'somewhere around the middle';
}

export function buildEmotionNarrative(input: NarrativeInput): string {
	if (input.dataPoints < MIN_NARRATIVE_POINTS || input.averageMood === null) {
		return SPARSE_NARRATIVE;
	}

	const sentences: string[] = [];
	const labels = input.topEmotions.map((emotion) => emotion.label.toLowerCase());
	if (labels.length) {
		sentences.push(
			`Your check-ins leaned toward ${joinLabels(labels)}, with the overall tone ${toneOf(input.averageMood)}.`
		);
	} else {
		sentences.push(`Your check-ins sat ${toneOf(input.averageMood)} this week.`);
	}

	if (input.delta !== null) {
		if (Math.abs(input.delta) < 0.5) {
			sentences.push('Compared with last week, things seemed about the same.');
		} else if (input.delta > 0) {
			sentences.push('Compared with last week, things seemed a little lighter.');
		} else {
			sentences.push('Compared with last week, things seemed a little heavier.');
		}
	}

	const biggest = [...input.notableShifts].sort(
		(a, b) => Math.abs(b.change) - Math.abs(a.change)
	)[0];
	if (biggest) {
		const direction = biggest.change > 0 ? 'lighter' : 'heavier';
		sentences.push(
			`A noticeable shift around ${weekdayName(biggest.date)}, when the day felt ${direction} than the one before.`
		);
	}

	sentences.push('This is a pattern in what you logged, not a diagnosis.');
	return sentences.join(' ');
}

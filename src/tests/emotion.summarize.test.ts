import { describe, expect, it } from 'vitest';
import {
	previousWeekStart,
	summarizeEmotionWeek,
	type SummaryMessageEmotion,
	type SummaryMoodLog
} from '$lib/server/emotion/summarize';
import {
	buildEmotionNarrative,
	SPARSE_NARRATIVE,
	weekdayName
} from '$lib/server/emotion/narrative';
import { startOfWeek } from '$lib/server/journal/weekly';
import { matchesDiagnosticLanguage } from '$lib/safety/blocklist';

const WEEK = '2026-07-20'; // a Monday
const at = (date: string, time = '12:00:00') => new Date(`${date}T${time}.000Z`);

const mood = (
	date: string,
	moodScore: number,
	moodLabel = 'calm',
	time?: string
): SummaryMoodLog => ({
	createdAt: at(date, time),
	moodScore,
	moodLabel
});
const message = (
	date: string,
	emotionLabel: string,
	moodScore: number | null,
	time?: string
): SummaryMessageEmotion => ({ createdAt: at(date, time), emotionLabel, moodScore });

describe('summarizeEmotionWeek', () => {
	const fixture = {
		weekStart: WEEK,
		moodLogs: [
			mood('2026-07-20', 2, 'calm'),
			mood('2026-07-21', 3, 'happy'),
			mood('2026-07-22', -1, 'tired'),
			mood('2026-07-23', 0, 'calm')
		],
		messageEmotions: [
			message('2026-07-22', 'anxious', -1),
			message('2026-07-23', 'calm', null),
			message('2026-07-24', 'tired', -2)
		],
		previous: {
			moodLogs: [mood('2026-07-14', -1, 'sad'), mood('2026-07-15', 0, 'neutral')],
			messageEmotions: [message('2026-07-16', 'sad', -2)]
		}
	};

	it('computes averages, the delta against last week and daily averages', () => {
		const summary = summarizeEmotionWeek(fixture);
		expect(summary.weekStart).toBe(WEEK);
		expect(summary.sampleSize).toEqual({ moods: 4, messages: 3 });
		// Scores 2, 3, -1, 0, -1, -2 (the null-score message is skipped) → 1/6.
		expect(summary.averageMood).toBe(0.2);
		expect(summary.previousAverageMood).toBe(-1);
		expect(summary.delta).toBe(1.2);
		expect(summary.dailyAverages).toEqual([
			{ date: '2026-07-20', average: 2 },
			{ date: '2026-07-21', average: 3 },
			{ date: '2026-07-22', average: -1 },
			{ date: '2026-07-23', average: 0 },
			{ date: '2026-07-24', average: -2 },
			{ date: '2026-07-25', average: null },
			{ date: '2026-07-26', average: null }
		]);
	});

	it('ranks at most three top emotions from check-ins and chat tone', () => {
		const { topEmotions } = summarizeEmotionWeek(fixture);
		expect(topEmotions).toEqual([
			{ label: 'calm', count: 3, share: 0.43 },
			{ label: 'tired', count: 2, share: 0.29 },
			{ label: 'anxious', count: 1, share: 0.14 }
		]);
	});

	it('flags day-to-day changes of two or more points as notable shifts', () => {
		const { notableShifts } = summarizeEmotionWeek(fixture);
		expect(notableShifts).toEqual([
			{ date: '2026-07-22', from: 3, to: -1, change: -4 },
			{ date: '2026-07-24', from: 0, to: -2, change: -2 }
		]);
	});

	it('writes a tentative narrative naming the biggest shift by weekday', () => {
		const { narrative } = summarizeEmotionWeek(fixture);
		expect(narrative).toContain('Your check-ins leaned toward calm, tired and anxious');
		expect(narrative).toContain('Compared with last week, things seemed a little lighter.');
		expect(narrative).toContain('A noticeable shift around Wednesday');
		expect(narrative).toContain('not a diagnosis');
	});

	it('leaves delta null without a previous week', () => {
		const summary = summarizeEmotionWeek({ ...fixture, previous: undefined });
		expect(summary.previousAverageMood).toBeNull();
		expect(summary.delta).toBeNull();
		expect(summary.narrative).not.toContain('Compared with last week');
	});

	it('takes the sparse branch with fewer than three data points', () => {
		const summary = summarizeEmotionWeek({
			weekStart: WEEK,
			moodLogs: [mood('2026-07-20', 1)],
			messageEmotions: [message('2026-07-21', 'calm', 1)]
		});
		expect(summary.narrative).toBe(SPARSE_NARRATIVE);
		expect(summary.averageMood).toBe(1);

		const empty = summarizeEmotionWeek({ weekStart: WEEK, moodLogs: [], messageEmotions: [] });
		expect(empty.averageMood).toBeNull();
		expect(empty.topEmotions).toEqual([]);
		expect(empty.notableShifts).toEqual([]);
		expect(empty.narrative).toBe(SPARSE_NARRATIVE);
	});

	it('uses UTC week boundaries consistent with startOfWeek', () => {
		// Sunday 23:59 UTC still belongs to the week; Monday 00:00 UTC starts the next one.
		const sundayLate = at('2026-07-26', '23:59:59');
		const nextMonday = at('2026-07-27', '00:00:00');
		const mondayStart = at('2026-07-20', '00:00:00');
		const sundayBefore = at('2026-07-19', '23:59:59');
		expect(startOfWeek(sundayLate)).toBe(WEEK);
		expect(startOfWeek(nextMonday)).toBe('2026-07-27');
		expect(previousWeekStart(WEEK)).toBe('2026-07-13');
		expect(startOfWeek(at(previousWeekStart(WEEK)))).toBe('2026-07-13');

		const summary = summarizeEmotionWeek({
			weekStart: WEEK,
			moodLogs: [
				{ createdAt: mondayStart, moodScore: 1, moodLabel: 'calm' },
				{ createdAt: sundayLate, moodScore: 1, moodLabel: 'calm' },
				{ createdAt: nextMonday, moodScore: 5, moodLabel: 'happy' },
				{ createdAt: sundayBefore, moodScore: -5, moodLabel: 'sad' }
			],
			messageEmotions: []
		});
		expect(summary.sampleSize.moods).toBe(2);
		expect(summary.averageMood).toBe(1);
		expect(summary.dailyAverages[0]).toEqual({ date: '2026-07-20', average: 1 });
		expect(summary.dailyAverages[6]).toEqual({ date: '2026-07-26', average: 1 });
	});

	it('ignores previous-week rows outside the previous week', () => {
		const summary = summarizeEmotionWeek({
			...fixture,
			previous: { moodLogs: [mood('2026-07-01', 5)], messageEmotions: [] }
		});
		expect(summary.previousAverageMood).toBeNull();
	});
});

describe('emotion narrative templates', () => {
	const base = { dataPoints: 5, topEmotions: [], notableShifts: [] };
	const variants = [
		buildEmotionNarrative({ ...base, dataPoints: 0, averageMood: null, delta: null }),
		buildEmotionNarrative({ ...base, averageMood: 3, delta: 0.2 }),
		buildEmotionNarrative({ ...base, averageMood: -3, delta: -2 }),
		buildEmotionNarrative({
			...base,
			averageMood: 0,
			delta: 1,
			topEmotions: [
				{ label: 'anxious', count: 3, share: 0.6 },
				{ label: 'sad', count: 1, share: 0.2 },
				{ label: 'overwhelmed', count: 1, share: 0.2 }
			],
			notableShifts: [{ date: '2026-07-22', from: 2, to: -1, change: -3 }]
		}),
		buildEmotionNarrative({
			...base,
			averageMood: 1,
			delta: null,
			notableShifts: [{ date: '2026-07-25', from: -2, to: 1, change: 3 }]
		})
	];

	it('never matches the diagnostic-claim blocklist', () => {
		for (const narrative of variants) {
			expect(matchesDiagnosticLanguage(narrative)).toBeNull();
		}
	});

	it('uses tentative wording for each branch', () => {
		expect(variants[0]).toBe(SPARSE_NARRATIVE);
		expect(variants[1]).toContain('about the same');
		expect(variants[2]).toContain('a little heavier');
		expect(variants[3]).toContain('A noticeable shift around Wednesday');
		expect(variants[4]).toContain('Saturday');
		expect(weekdayName('2026-07-20')).toBe('Monday');
	});
});

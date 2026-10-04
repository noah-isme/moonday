import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CYCLE_MS, SESSION_MS, breathPhase, sessionSecondsLeft } from '$lib/breathing/session';
import { breathCurve } from '$lib/moon/expressions';

describe('breathing session', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('is a 10 s cycle inside a one-minute session', () => {
		expect(CYCLE_MS).toBe(10_000);
		expect(SESSION_MS).toBe(60_000);
	});

	it('counts in 4…1 then out 6…1', () => {
		const seconds = Array.from({ length: 10 }, (_, s) => breathPhase(s * 1000 + 500));
		expect(seconds.map((p) => p.phase)).toEqual([
			'in',
			'in',
			'in',
			'in',
			'out',
			'out',
			'out',
			'out',
			'out',
			'out'
		]);
		expect(seconds.map((p) => p.secondsLeft)).toEqual([4, 3, 2, 1, 6, 5, 4, 3, 2, 1]);
		expect(breathPhase(0)).toEqual({ cycle: 0, phase: 'in', secondsLeft: 4, progress: 0 });
		expect(breathPhase(4000)).toMatchObject({ phase: 'out', secondsLeft: 6 });
		expect(breathPhase(10_000)).toMatchObject({ cycle: 1, phase: 'in', secondsLeft: 4 });
		expect(breathPhase(-50)).toEqual(breathPhase(0));
	});

	it('progress uses the same arithmetic as the moon guide ring', () => {
		for (const e of [0, 1, 3999, 4000, 9999, 10_000, 12_345, 59_999]) {
			expect(breathPhase(e).progress).toBe((e % 10000) / 10000);
		}
		// The inhale/exhale switch lines up with the moon's 40/60 breath curve peak.
		expect(breathCurve(breathPhase(4000).progress)).toBeCloseTo(1, 10);
	});

	it('advances with the clock (fake timers)', () => {
		const startedAt = Date.now();
		const read = () => breathPhase(Date.now() - startedAt);

		expect(read()).toMatchObject({ cycle: 0, phase: 'in', secondsLeft: 4 });
		vi.advanceTimersByTime(2500);
		expect(read()).toMatchObject({ phase: 'in', secondsLeft: 2 });
		vi.advanceTimersByTime(2000);
		expect(read()).toMatchObject({ phase: 'out', secondsLeft: 6 });
		vi.advanceTimersByTime(6000);
		expect(read()).toMatchObject({ cycle: 1, phase: 'in', secondsLeft: 4 });

		expect(sessionSecondsLeft(Date.now() - startedAt)).toBe(50);
		vi.advanceTimersByTime(SESSION_MS);
		expect(sessionSecondsLeft(Date.now() - startedAt)).toBe(0);
	});
});

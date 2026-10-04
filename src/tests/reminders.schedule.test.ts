import { describe, expect, it } from 'vitest';
import {
	MISSED_SLOT_GRACE_MS,
	SLOT_HOURS,
	latestCheckInAtOrBefore,
	nextCheckInAt,
	shouldFire
} from '$lib/reminders/schedule';

// Local-time constructors keep these tests independent of the machine's zone.
// 2026-10-02 is a Friday, 10-03 Saturday, 10-04 Sunday, 10-05 Monday.
const at = (month: number, day: number, hour: number, minute = 0, year = 2026) =>
	new Date(year, month - 1, day, hour, minute, 0, 0);

describe('reminder schedule', () => {
	it('uses the agreed local slot hours', () => {
		expect(SLOT_HOURS).toEqual({ morning: 9, afternoon: 14, evening: 20 });
		expect(MISSED_SLOT_GRACE_MS).toBe(30 * 60_000);
	});

	it('returns a later slot on the same day', () => {
		expect(nextCheckInAt(at(10, 5, 7, 30), 'morning', 'daily')).toEqual(at(10, 5, 9));
		expect(nextCheckInAt(at(10, 5, 9, 1), 'afternoon', 'daily')).toEqual(at(10, 5, 14));
	});

	it('is strictly after now: exactly at the slot moves to the next day', () => {
		expect(nextCheckInAt(at(10, 5, 9), 'morning', 'daily')).toEqual(at(10, 6, 9));
		expect(nextCheckInAt(at(10, 5, 21), 'evening', 'daily')).toEqual(at(10, 6, 20));
	});

	it('crosses month and year boundaries', () => {
		expect(nextCheckInAt(at(10, 31, 22), 'morning', 'daily')).toEqual(at(11, 1, 9));
		expect(nextCheckInAt(at(12, 31, 21), 'evening', 'daily')).toEqual(at(1, 1, 20, 0, 2027));
	});

	it('skips the weekend for weekdays', () => {
		// Friday evening, after the slot -> Monday.
		expect(nextCheckInAt(at(10, 2, 21), 'evening', 'weekdays')).toEqual(at(10, 5, 20));
		// Saturday morning -> Monday.
		expect(nextCheckInAt(at(10, 3, 8), 'morning', 'weekdays')).toEqual(at(10, 5, 9));
		// Daily keeps the weekend.
		expect(nextCheckInAt(at(10, 3, 8), 'morning', 'daily')).toEqual(at(10, 3, 9));
	});

	it('never repeats a slot that was already shown', () => {
		// Shown at 09:05; even if the clock reads 08:59 (e.g. adjusted back), the
		// next slot is after the shown one.
		const shown = at(10, 5, 9, 5);
		expect(nextCheckInAt(at(10, 5, 8, 59), 'morning', 'daily', shown)).toEqual(at(10, 6, 9));
		expect(nextCheckInAt(at(10, 5, 8, 59), 'morning', 'daily', null)).toEqual(at(10, 5, 9));
		expect(nextCheckInAt(at(10, 5, 8, 59).getTime(), 'morning', 'daily', shown.getTime())).toEqual(
			at(10, 6, 9)
		);
	});

	it('finds the latest slot at or before now', () => {
		expect(latestCheckInAtOrBefore(at(10, 5, 9), 'morning', 'daily')).toEqual(at(10, 5, 9));
		expect(latestCheckInAtOrBefore(at(10, 5, 8), 'morning', 'daily')).toEqual(at(10, 4, 9));
		// Monday 08:00 with weekdays -> the previous Friday.
		expect(latestCheckInAtOrBefore(at(10, 5, 8), 'morning', 'weekdays')).toEqual(at(10, 2, 9));
	});

	it('fires within the grace window and skips a slot missed for longer', () => {
		const slot = at(10, 5, 9);
		expect(shouldFire(at(10, 5, 9), slot)).toBe(true);
		expect(shouldFire(at(10, 5, 9, 30), slot)).toBe(true);
		expect(shouldFire(at(10, 5, 9, 31), slot)).toBe(false);
		expect(shouldFire(at(10, 5, 13), slot)).toBe(false); // woke from sleep hours later
		expect(shouldFire(at(10, 5, 8, 59), slot)).toBe(false); // not reached yet
	});

	it('keeps the wall-clock hour on every day of the year (DST-agnostic)', () => {
		let cursor = at(1, 1, 0);
		for (let i = 0; i < 366; i++) {
			const next = nextCheckInAt(cursor, 'evening', 'daily');
			expect(next.getHours()).toBe(20);
			expect(next.getMinutes()).toBe(0);
			cursor = next;
		}
		expect(cursor.getFullYear()).toBe(2027);
	});
});

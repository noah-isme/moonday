/**
 * Pure scheduling for the optional in-app check-in reminders. All slots are in
 * the browser's local time and are built with the `Date(y, m, d, h)`
 * constructor, so a DST change moves the instant but never the wall-clock hour.
 */

export type CheckInTime = 'morning' | 'afternoon' | 'evening';
export type CheckInFrequency = 'daily' | 'weekdays';

/** Local wall-clock hour for each check-in time preference. */
export const SLOT_HOURS: Record<CheckInTime, number> = {
	morning: 9,
	afternoon: 14,
	evening: 20
};

/**
 * How late a slot may still be shown. A slot missed by more than this (the
 * machine was asleep, the tab was closed) is skipped, never shown late.
 */
export const MISSED_SLOT_GRACE_MS = 30 * 60_000;

type Instant = Date | number;

const toMs = (value: Instant): number => (typeof value === 'number' ? value : value.getTime());

function slotOn(year: number, month: number, day: number, time: CheckInTime): Date {
	return new Date(year, month, day, SLOT_HOURS[time], 0, 0, 0);
}

function isAllowedDay(date: Date, frequency: CheckInFrequency): boolean {
	if (frequency === 'daily') return true;
	const weekday = date.getDay();
	return weekday !== 0 && weekday !== 6;
}

/**
 * The next reminder slot strictly after `now`, and strictly after
 * `lastShownAt` when given (so a slot that was already shown is not repeated).
 * Weekends are skipped for `weekdays`.
 */
export function nextCheckInAt(
	now: Instant,
	time: CheckInTime,
	frequency: CheckInFrequency,
	lastShownAt?: Instant | null
): Date {
	const floor = Math.max(toMs(now), lastShownAt == null ? -Infinity : toMs(lastShownAt));
	const start = new Date(floor);
	// Eight days always reach an allowed day, even from a Friday evening.
	for (let offset = 0; offset <= 8; offset++) {
		const slot = slotOn(start.getFullYear(), start.getMonth(), start.getDate() + offset, time);
		if (slot.getTime() > floor && isAllowedDay(slot, frequency)) return slot;
	}
	throw new Error('No check-in slot found within eight days');
}

/**
 * The most recent allowed slot at or before `now` (today's or an earlier
 * day's), used to decide whether a slot is due when a timer fires.
 */
export function latestCheckInAtOrBefore(
	now: Instant,
	time: CheckInTime,
	frequency: CheckInFrequency
): Date {
	const nowMs = toMs(now);
	const start = new Date(nowMs);
	for (let offset = 0; offset <= 8; offset++) {
		const slot = slotOn(start.getFullYear(), start.getMonth(), start.getDate() - offset, time);
		if (slot.getTime() <= nowMs && isAllowedDay(slot, frequency)) return slot;
	}
	throw new Error('No check-in slot found within eight days');
}

/** True when `slot` has been reached and was missed by no more than the grace window. */
export function shouldFire(now: Instant, slot: Instant): boolean {
	const late = toMs(now) - toMs(slot);
	return late >= 0 && late <= MISSED_SLOT_GRACE_MS;
}

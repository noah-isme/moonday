import { describe, expect, it, vi } from 'vitest';
import {
	CHECK_IN_NOTIFICATION,
	LAST_REMINDER_KEY,
	MAX_TIMER_MS,
	readNotificationPermission,
	startReminderLoop,
	type ReminderNotification,
	type ReminderSettings
} from '$lib/reminders/notifier';

const at = (month: number, day: number, hour: number, minute = 0) =>
	new Date(2026, month - 1, day, hour, minute, 0, 0).getTime();

function memoryStorage(initial: Record<string, string> = {}) {
	const data = new Map(Object.entries(initial));
	return {
		data,
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => void data.set(key, value)
	};
}

/** Fake clock + single-slot timer queue driven by the test. */
function harness(options: {
	start: number;
	settings?: Partial<ReminderSettings>;
	permission?: string;
	storage?: ReturnType<typeof memoryStorage> | null;
}) {
	let clock = options.start;
	let nextId = 1;
	const timers = new Map<number, { callback: () => void; due: number; delay: number }>();
	const notifications: ReminderNotification[] = [];
	const settings: ReminderSettings = {
		enabled: true,
		time: 'morning',
		frequency: 'daily',
		...options.settings
	};
	const permission = options.permission ?? 'granted';
	const storage = options.storage === undefined ? memoryStorage() : options.storage;
	const clearTimer = vi.fn((id: number) => void timers.delete(id));

	const stop = startReminderLoop<number>({
		getSettings: () => settings,
		now: () => clock,
		setTimer: (callback, delay) => {
			const id = nextId++;
			timers.set(id, { callback, due: clock + delay, delay });
			return id;
		},
		clearTimer,
		notify: (n) => void notifications.push(n),
		getPermission: () => permission,
		storage
	});

	return {
		stop,
		timers,
		notifications,
		storage,
		clearTimer,
		get onlyTimer() {
			expect(timers.size).toBe(1);
			return [...timers.values()][0];
		},
		/** Advance the clock to the armed timer (or `to`) and run it. */
		fire(to?: number) {
			const [id, timer] = [...timers.entries()][0];
			timers.delete(id);
			clock = to ?? timer.due;
			timer.callback();
		}
	};
}

describe('reminder notifier', () => {
	it('arms one timer for the next slot and notifies when it is reached', () => {
		const h = harness({ start: at(10, 5, 8) });
		expect(h.notifications).toHaveLength(0);
		expect(h.onlyTimer.delay).toBe(60 * 60_000);

		h.fire();
		expect(h.notifications).toEqual([CHECK_IN_NOTIFICATION]);
		expect(h.notifications[0]).toEqual({
			title: 'MOONDAY',
			body: 'A moment for a quick check-in?',
			tag: 'moonday-checkin'
		});
		expect(h.storage?.data.get(LAST_REMINDER_KEY)).toBe(String(at(10, 5, 9)));
		// Re-armed for tomorrow, capped at six hours.
		expect(h.onlyTimer.delay).toBe(MAX_TIMER_MS);
	});

	it('caps long waits at six hours and re-evaluates without notifying', () => {
		const h = harness({ start: at(10, 5, 10) });
		expect(h.onlyTimer.delay).toBe(MAX_TIMER_MS);
		h.fire();
		h.fire();
		h.fire(); // 04:00 next day
		expect(h.notifications).toHaveLength(0);
		expect(h.onlyTimer.due).toBe(at(10, 6, 9));
		h.fire();
		expect(h.notifications).toHaveLength(1);
	});

	it('skips a slot missed beyond the grace window (sleep/wake)', () => {
		const h = harness({ start: at(10, 5, 8) });
		h.fire(at(10, 5, 9, 45)); // machine slept through 09:00
		expect(h.notifications).toHaveLength(0);
		expect(h.storage?.data.has(LAST_REMINDER_KEY)).toBe(false);
		expect(h.onlyTimer.due).toBeLessThanOrEqual(at(10, 6, 9));
	});

	it('still fires inside the grace window', () => {
		const h = harness({ start: at(10, 5, 8) });
		h.fire(at(10, 5, 9, 20));
		expect(h.notifications).toHaveLength(1);
	});

	it('does not repeat a slot already shown (e.g. after a reload)', () => {
		const storage = memoryStorage({ [LAST_REMINDER_KEY]: String(at(10, 5, 9, 2)) });
		const h = harness({ start: at(10, 5, 9, 10), storage });
		expect(h.notifications).toHaveLength(0);
		expect(h.onlyTimer.delay).toBe(MAX_TIMER_MS);
	});

	it('never notifies without granted permission', () => {
		for (const permission of ['default', 'denied']) {
			const h = harness({ start: at(10, 5, 8), permission });
			h.fire();
			expect(h.notifications).toHaveLength(0);
			expect(h.storage?.data.has(LAST_REMINDER_KEY)).toBe(false);
			h.stop();
		}
	});

	it('does nothing when reminders are disabled', () => {
		const h = harness({ start: at(10, 5, 9), settings: { enabled: false } });
		expect(h.notifications).toHaveLength(0);
		expect(h.timers.size).toBe(0);
	});

	it('respects weekdays', () => {
		const h = harness({ start: at(10, 3, 8), settings: { frequency: 'weekdays' } }); // Saturday
		while (h.onlyTimer.due < at(10, 5, 9)) h.fire();
		expect(h.notifications).toHaveLength(0);
		h.fire();
		expect(h.notifications).toHaveLength(1);
	});

	it('stop() clears the armed timer and later callbacks are inert', () => {
		const h = harness({ start: at(10, 5, 8) });
		const timer = h.onlyTimer;
		h.stop();
		expect(h.clearTimer).toHaveBeenCalledTimes(1);
		expect(h.timers.size).toBe(0);
		timer.callback();
		expect(h.notifications).toHaveLength(0);
	});

	it('keeps running without storage and when notify throws', () => {
		const h = harness({ start: at(10, 5, 8), storage: null });
		h.fire();
		expect(h.notifications).toHaveLength(1);

		let calls = 0;
		const timers: Array<() => void> = [];
		let clock = at(10, 5, 9);
		startReminderLoop<number>({
			getSettings: () => ({ enabled: true, time: 'morning', frequency: 'daily' }),
			now: () => clock,
			setTimer: (cb) => timers.push(cb),
			clearTimer: () => undefined,
			notify: () => {
				calls++;
				throw new Error('blocked');
			},
			getPermission: () => 'granted',
			storage: {
				getItem: () => {
					throw new Error('SecurityError');
				},
				setItem: () => {
					throw new Error('SecurityError');
				}
			}
		});
		expect(calls).toBe(1);
		expect(timers).toHaveLength(1);
		clock = at(10, 6, 9);
		timers[0]();
		expect(calls).toBe(2);
	});

	it('reads permission safely where Notification does not exist', () => {
		expect(readNotificationPermission({})).toBe('denied');
		expect(readNotificationPermission({ Notification: undefined })).toBe('denied');
		expect(readNotificationPermission({ Notification: { permission: 'granted' } })).toBe('granted');
		expect(readNotificationPermission({ Notification: { permission: 'default' } })).toBe('default');
		// Node has no Notification global: the default scope must not throw.
		expect(readNotificationPermission()).toBe('denied');
	});

	it('does not notify in an environment without Notification', () => {
		const h = harness({ start: at(10, 5, 8), permission: readNotificationPermission({}) });
		h.fire();
		expect(h.notifications).toHaveLength(0);
	});
});

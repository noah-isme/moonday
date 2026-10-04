/**
 * In-app check-in reminder loop. Runs only while a MOONDAY tab/window is open;
 * there is no push server. Every side effect is injected so the loop is
 * testable without timers, `Notification` or `localStorage`.
 */
import {
	latestCheckInAtOrBefore,
	nextCheckInAt,
	shouldFire,
	type CheckInFrequency,
	type CheckInTime
} from './schedule';

export const LAST_REMINDER_KEY = 'moonday_last_reminder_at';

/** Re-evaluate at least this often, so a long sleep or clock change is noticed. */
export const MAX_TIMER_MS = 6 * 60 * 60_000;

export const CHECK_IN_NOTIFICATION = {
	title: 'MOONDAY',
	body: 'A moment for a quick check-in?',
	tag: 'moonday-checkin'
} as const;

export interface ReminderSettings {
	enabled: boolean;
	time: CheckInTime;
	frequency: CheckInFrequency;
}

export interface ReminderNotification {
	title: string;
	body: string;
	tag: string;
}

export interface ReminderStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

export interface ReminderLoopDeps<TimerHandle = unknown> {
	getSettings: () => ReminderSettings;
	now: () => number;
	setTimer: (callback: () => void, delayMs: number) => TimerHandle;
	clearTimer: (handle: TimerHandle) => void;
	notify: (notification: ReminderNotification) => void | Promise<unknown>;
	getPermission: () => string;
	storage: ReminderStorage | null;
}

/**
 * `Notification.permission`, or `'denied'` where the API does not exist
 * (SSR, older browsers, some embedded webviews). Never reads it unguarded.
 */
export function readNotificationPermission(scope: { Notification?: unknown } = globalThis): string {
	const api = scope.Notification as { permission?: unknown } | undefined;
	if (typeof api === 'undefined' || api === null) return 'denied';
	return typeof api.permission === 'string' ? api.permission : 'denied';
}

function readLastShown(storage: ReminderStorage | null): number | null {
	if (!storage) return null;
	try {
		const raw = storage.getItem(LAST_REMINDER_KEY);
		if (!raw) return null;
		const value = Number(raw);
		return Number.isFinite(value) ? value : null;
	} catch {
		return null;
	}
}

function writeLastShown(storage: ReminderStorage | null, value: number): void {
	if (!storage) return;
	try {
		storage.setItem(LAST_REMINDER_KEY, String(value));
	} catch {
		// Private mode or blocked storage: the reminder still showed; at worst it
		// may repeat within the same grace window after a reload.
	}
}

/**
 * Starts the loop: evaluates immediately, then keeps exactly one timer armed
 * for `min(nextSlot - now, MAX_TIMER_MS)`. Returns `stop()`.
 */
export function startReminderLoop<TimerHandle>(deps: ReminderLoopDeps<TimerHandle>): () => void {
	let timer: TimerHandle | null = null;
	let stopped = false;

	const evaluate = () => {
		timer = null;
		if (stopped) return;
		const settings = deps.getSettings();
		if (!settings.enabled) return;

		const now = deps.now();
		let lastShown = readLastShown(deps.storage);
		const due = latestCheckInAtOrBefore(now, settings.time, settings.frequency).getTime();
		const alreadyShown = lastShown !== null && lastShown >= due;

		if (!alreadyShown && shouldFire(now, due) && deps.getPermission() === 'granted') {
			try {
				const result = deps.notify({ ...CHECK_IN_NOTIFICATION });
				if (result && typeof (result as Promise<unknown>).catch === 'function') {
					(result as Promise<unknown>).catch(() => undefined);
				}
			} catch {
				// A failed notification must never break the loop.
			}
			writeLastShown(deps.storage, now);
			lastShown = now;
		}

		const next = nextCheckInAt(now, settings.time, settings.frequency, lastShown).getTime();
		const delay = Math.max(1, Math.min(next - now, MAX_TIMER_MS));
		timer = deps.setTimer(evaluate, delay);
	};

	evaluate();

	return () => {
		stopped = true;
		if (timer !== null) deps.clearTimer(timer);
		timer = null;
	};
}

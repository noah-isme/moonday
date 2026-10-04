/**
 * Pure timing for the "Breathe with me" session: 4 s in, 6 s out, one minute.
 * No Svelte or DOM imports, so the overlay text and the moon's guide ring can
 * share this arithmetic and stay in lock-step.
 */

export const INHALE_MS = 4_000;
export const EXHALE_MS = 6_000;
export const CYCLE_MS = INHALE_MS + EXHALE_MS;
export const SESSION_MS = 60_000;

export type BreathPhase = {
	/** Zero-based breath number. */
	cycle: number;
	phase: 'in' | 'out';
	/** Whole seconds left in the current phase: 4…1 breathing in, 6…1 breathing out. */
	secondsLeft: number;
	/** Position in the current 10 s cycle, 0..1; the inhale ends at 0.4. */
	progress: number;
};

export function breathPhase(elapsedMs: number): BreathPhase {
	const e = Math.max(0, elapsedMs);
	const within = e % CYCLE_MS;
	const inhaling = within < INHALE_MS;
	return {
		cycle: Math.floor(e / CYCLE_MS),
		phase: inhaling ? 'in' : 'out',
		secondsLeft: Math.ceil(((inhaling ? INHALE_MS : CYCLE_MS) - within) / 1000),
		progress: within / CYCLE_MS
	};
}

/** Whole seconds remaining in a session of `durationMs`, never negative. */
export function sessionSecondsLeft(elapsedMs: number, durationMs = SESSION_MS): number {
	return Math.max(0, Math.ceil((durationMs - Math.max(0, elapsedMs)) / 1000));
}

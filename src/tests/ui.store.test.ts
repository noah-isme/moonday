import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DECAY_MS, HOLD_MS, UIStore, uiStore } from '../lib/stores/ui.svelte';

describe('UIStore', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	describe('activity', () => {
		it('should initialize idle with a neutral affect', () => {
			const store = new UIStore();
			expect(store.activity).toBe('idle');
			expect(store.activityLabel).toBe('Idle');
			expect(store.affect).toEqual({ label: 'neutral', confidence: 0, moodScore: 0, since: 0 });
			expect(store.audioLevel).toBeNull();
		});

		it('should update activity when setActivity is called', () => {
			const store = new UIStore();
			store.setActivity('listening');
			expect(store.activity).toBe('listening');
			expect(store.activityLabel).toBe('Listening');
		});

		it('should auto-idle speaking activity after 10 seconds', () => {
			const store = new UIStore();
			store.setActivity('speaking');
			expect(store.activity).toBe('speaking');

			vi.advanceTimersByTime(9900);
			expect(store.activity).toBe('speaking');

			vi.advanceTimersByTime(100);
			expect(store.activity).toBe('idle');
		});

		it('should auto-idle thinking activity after 10 seconds', () => {
			const store = new UIStore();
			store.setActivity('thinking');
			expect(store.activity).toBe('thinking');

			vi.advanceTimersByTime(10000);
			expect(store.activity).toBe('idle');
		});

		it('should not auto-idle listening activity', () => {
			const store = new UIStore();
			store.setActivity('listening');
			vi.advanceTimersByTime(10000);
			expect(store.activity).toBe('listening');
		});

		it('should clear previous timeout when switching to another timed activity', () => {
			const store = new UIStore();
			store.setActivity('speaking');
			vi.advanceTimersByTime(5000);
			expect(store.activity).toBe('speaking');

			store.setActivity('thinking');
			vi.advanceTimersByTime(6000);
			expect(store.activity).toBe('thinking');

			vi.advanceTimersByTime(4000);
			expect(store.activity).toBe('idle');
		});

		it('should clear timeout when switching to a non-timed activity', () => {
			const store = new UIStore();
			store.setActivity('speaking');
			vi.advanceTimersByTime(5000);

			store.setActivity('listening');
			vi.advanceTimersByTime(10000);
			expect(store.activity).toBe('listening');
		});

		it('turn activity beats composer focus', () => {
			const store = new UIStore();
			store.setComposerFocused(true);
			expect(store.activity).toBe('listening');
			store.setActivity('thinking');
			expect(store.activity).toBe('thinking');
		});

		it('mic listening beats composer focus and voice speaking', () => {
			const store = new UIStore();
			store.setComposerFocused(true);
			store.setVoiceSpeaking(true);
			store.setMicListening(true);
			expect(store.activity).toBe('listening');
			store.setMicListening(false);
			expect(store.activity).toBe('speaking');
		});

		it('voice speaking beats composer focus when the turn is idle', () => {
			const store = new UIStore();
			store.setComposerFocused(true);
			store.setVoiceSpeaking(true);
			expect(store.activity).toBe('speaking');
			store.setVoiceSpeaking(false);
			expect(store.activity).toBe('listening');
			store.setComposerFocused(false);
			expect(store.activity).toBe('idle');
		});
	});

	describe('affect', () => {
		it('applies the first label immediately', () => {
			const store = new UIStore();
			store.setAffect({ label: 'anxious', confidence: 0.8, moodScore: -2 });
			expect(store.affect).toEqual({
				label: 'anxious',
				confidence: 0.8,
				moodScore: -2,
				since: Date.now()
			});
		});

		it('holds a different label until HOLD_MS has passed, then applies it', () => {
			const store = new UIStore();
			store.setAffect({ label: 'anxious', confidence: 0.8, moodScore: -2 });
			vi.advanceTimersByTime(1000);
			store.setAffect({ label: 'happy', confidence: 0.9, moodScore: 3 });
			expect(store.affect.label).toBe('anxious');

			vi.advanceTimersByTime(HOLD_MS - 1001);
			expect(store.affect.label).toBe('anxious');

			vi.advanceTimersByTime(1);
			expect(store.affect.label).toBe('happy');
			expect(store.affect.confidence).toBe(0.9);
			expect(store.affect.since).toBe(Date.now());
		});

		it('force bypasses the hold', () => {
			const store = new UIStore();
			store.setAffect({ label: 'anxious', confidence: 0.8, moodScore: -2 });
			store.setAffect({ label: 'happy', confidence: 1, moodScore: 3 }, { force: true });
			expect(store.affect.label).toBe('happy');

			// No stale pending label surfaces later.
			vi.advanceTimersByTime(HOLD_MS);
			expect(store.affect.label).toBe('happy');
		});

		it('merges the same label without resetting since', () => {
			const store = new UIStore();
			store.setAffect({ label: 'sad', confidence: 0.5, moodScore: -1 });
			const since = store.affect.since;
			vi.advanceTimersByTime(2000);
			store.setAffect({ label: 'sad', confidence: 0.9, moodScore: -3 });
			expect(store.affect).toEqual({ label: 'sad', confidence: 0.9, moodScore: -3, since });
		});

		it('decays to neutral after DECAY_MS, and a same-label signal refreshes the decay', () => {
			const store = new UIStore();
			store.setAffect({ label: 'sad', confidence: 0.7, moodScore: -2 });
			vi.advanceTimersByTime(DECAY_MS - 1000);
			store.setAffect({ label: 'sad', confidence: 0.7, moodScore: -2 });
			vi.advanceTimersByTime(1000);
			expect(store.affect.label).toBe('sad');

			vi.advanceTimersByTime(DECAY_MS);
			expect(store.affect.label).toBe('neutral');
			expect(store.affect.confidence).toBe(0);
		});

		it('reset clears timers, affect and activity inputs', () => {
			const store = new UIStore();
			const dispose = vi.fn();
			store.audioLevel = { sample: () => 0.5, dispose };
			store.setActivity('speaking');
			store.setComposerFocused(true);
			store.setMicListening(true);
			store.setVoiceSpeaking(true);
			store.setAffect({ label: 'anxious', confidence: 0.8, moodScore: -2 });
			store.setAffect({ label: 'happy', confidence: 0.8, moodScore: 2 });
			store.mouth.pulse(0.8);

			store.reset();

			expect(store.activity).toBe('idle');
			expect(store.affect).toEqual({ label: 'neutral', confidence: 0, moodScore: 0, since: 0 });
			expect(store.mouth.sample()).toBe(0);
			expect(dispose).toHaveBeenCalledOnce();
			expect(store.audioLevel).toBeNull();

			// The held 'happy' must not apply after reset.
			vi.advanceTimersByTime(DECAY_MS + HOLD_MS);
			expect(store.affect.label).toBe('neutral');
			expect(store.activity).toBe('idle');
		});
	});

	describe('breathing', () => {
		it('starts inactive, then starts and stops a session', () => {
			const store = new UIStore();
			expect(store.breathing).toEqual({ active: false, startedAt: 0, durationMs: 0 });

			store.startBreathing();
			expect(store.breathing).toEqual({
				active: true,
				startedAt: Date.parse('2026-01-01T00:00:00Z'),
				durationMs: 60_000
			});

			vi.advanceTimersByTime(5000);
			store.startBreathing(30_000);
			expect(store.breathing.startedAt).toBe(Date.parse('2026-01-01T00:00:05Z'));
			expect(store.breathing.durationMs).toBe(30_000);

			store.stopBreathing();
			expect(store.breathing.active).toBe(false);
		});

		it('reset ends an active session', () => {
			const store = new UIStore();
			store.startBreathing();
			store.reset();
			expect(store.breathing).toEqual({ active: false, startedAt: 0, durationMs: 0 });
		});
	});

	describe('gentle', () => {
		it('is on for the requested window, then turns off', () => {
			const store = new UIStore();
			expect(store.gentle).toBe(false);

			store.setGentle(3000);
			expect(store.gentle).toBe(true);
			expect(store.gentleUntil).toBe(Date.parse('2026-01-01T00:00:03Z'));

			vi.advanceTimersByTime(2999);
			expect(store.gentle).toBe(true);
			vi.advanceTimersByTime(1);
			expect(store.gentle).toBe(false);
			expect(store.gentleUntil).toBe(0);
		});

		it('a later call replaces the window, and 0 turns it off', () => {
			const store = new UIStore();
			store.setGentle(1000);
			store.setGentle(5000);
			vi.advanceTimersByTime(1000);
			expect(store.gentle).toBe(true);
			store.setGentle(0);
			expect(store.gentle).toBe(false);
			vi.advanceTimersByTime(10_000);
			expect(store.gentle).toBe(false);
		});

		it('reset clears gentle, its timer, and the persona id', () => {
			const store = new UIStore();
			store.setGentle(5000);
			store.setPersonaId('calm');
			expect(store.personaId).toBe('calm');
			store.reset();
			expect(store.gentle).toBe(false);
			expect(store.gentleUntil).toBe(0);
			expect(store.personaId).toBeNull();
			store.setGentle(0);
			vi.advanceTimersByTime(10_000);
			expect(store.gentleUntil).toBe(0);
		});
	});

	it('should export a singleton uiStore instance', () => {
		expect(uiStore).toBeInstanceOf(UIStore);
	});
});

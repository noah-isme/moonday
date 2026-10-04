import type { EmotionLabel } from '$lib/emotion/palette';
import { MouthEnvelope } from '$lib/moon/mouth';

/** What the moon is doing right now. */
export type MoonActivity = 'idle' | 'listening' | 'thinking' | 'speaking';

/** How the moon is feeling, weighted by classifier confidence. */
export type MoonAffect = {
	label: EmotionLabel;
	confidence: number;
	moodScore: number;
	/** Epoch ms when this label was first applied; 0 for the initial neutral state. */
	since: number;
};

export type AffectInput = Pick<MoonAffect, 'label' | 'confidence' | 'moodScore'>;

/** Live amplitude source for spoken audio (see `src/lib/moon/audioLevel.ts`). */
export type AudioLevelSource = { sample(): number; dispose(): void };

export type NoticeTone = 'success' | 'info' | 'error';

export type UINotice = {
	message: string;
	tone: NoticeTone;
};

/** A new label must wait this long after the previous one before replacing it. */
export const HOLD_MS = 6000;
/** Affect drifts back to neutral after this long without a new signal. */
export const DECAY_MS = 120000;
/** Speaking/thinking turn activity falls back to idle after this long without a refresh. */
const ACTIVITY_IDLE_MS = 10000;

const ACTIVITY_LABELS: Record<MoonActivity, string> = {
	idle: 'Idle',
	listening: 'Listening',
	thinking: 'Thinking',
	speaking: 'Speaking'
};

function neutralAffect(since = 0): MoonAffect {
	return { label: 'neutral', confidence: 0, moodScore: 0, since };
}

export class UIStore {
	notice = $state<UINotice | null>(null);

	// Activity inputs. `activity` is derived from these by precedence.
	turnActivity = $state<MoonActivity>('idle');
	micListening = $state(false);
	voiceSpeaking = $state(false);
	composerFocused = $state(false);

	activity: MoonActivity = $derived(
		this.turnActivity !== 'idle'
			? this.turnActivity
			: this.micListening
				? 'listening'
				: this.voiceSpeaking
					? 'speaking'
					: this.composerFocused
						? 'listening'
						: 'idle'
	);
	activityLabel: string = $derived(ACTIVITY_LABELS[this.activity]);

	affect = $state<MoonAffect>(neutralAffect());

	/** Non-reactive mouth envelope pulsed by streamed tokens and speech boundaries. */
	mouth = new MouthEnvelope();
	/** Non-reactive amplitude source for Kokoro playback, when available. */
	audioLevel: AudioLevelSource | null = null;

	private timeoutId: ReturnType<typeof setTimeout> | null = null;
	private noticeTimeoutId: ReturnType<typeof setTimeout> | null = null;
	private pendingAffect: AffectInput | null = null;
	private holdTimeoutId: ReturnType<typeof setTimeout> | null = null;
	private decayTimeoutId: ReturnType<typeof setTimeout> | null = null;
	private heldUntil = 0;

	setNotice(message: string, tone: NoticeTone = 'success') {
		this.notice = { message, tone };
		if (this.noticeTimeoutId) clearTimeout(this.noticeTimeoutId);
		this.noticeTimeoutId = setTimeout(() => {
			this.notice = null;
			this.noticeTimeoutId = null;
		}, 4000);
	}

	clearNotice() {
		this.notice = null;
		if (this.noticeTimeoutId) clearTimeout(this.noticeTimeoutId);
		this.noticeTimeoutId = null;
	}

	setActivity(activity: MoonActivity) {
		this.turnActivity = activity;

		if (this.timeoutId) {
			clearTimeout(this.timeoutId);
			this.timeoutId = null;
		}

		if (activity === 'speaking' || activity === 'thinking') {
			this.timeoutId = setTimeout(() => {
				this.turnActivity = 'idle';
				this.timeoutId = null;
			}, ACTIVITY_IDLE_MS);
		}
	}

	setMicListening(listening: boolean) {
		this.micListening = listening;
	}

	setVoiceSpeaking(speaking: boolean) {
		this.voiceSpeaking = speaking;
	}

	setComposerFocused(focused: boolean) {
		this.composerFocused = focused;
	}

	/**
	 * Feed a new emotional signal to the moon.
	 *
	 * The same label refreshes confidence and decay without restarting the hold.
	 * A different label arriving within `HOLD_MS` of the last change is deferred
	 * until the hold expires (the latest one wins), unless `force` is set.
	 */
	setAffect(input: AffectInput, options: { force?: boolean } = {}) {
		const now = Date.now();

		if (input.label === this.affect.label) {
			this.clearPendingAffect();
			this.affect = {
				...this.affect,
				confidence: input.confidence,
				moodScore: input.moodScore
			};
			this.armDecay();
			return;
		}

		if (!options.force && now < this.heldUntil) {
			this.pendingAffect = { ...input };
			if (!this.holdTimeoutId) {
				this.holdTimeoutId = setTimeout(() => {
					this.holdTimeoutId = null;
					const pending = this.pendingAffect;
					this.pendingAffect = null;
					if (pending) this.applyAffect(pending);
				}, this.heldUntil - now);
			}
			return;
		}

		this.clearPendingAffect();
		this.applyAffect(input);
	}

	/** Clear every timer and return all moon inputs to their initial state. */
	reset() {
		if (this.timeoutId) clearTimeout(this.timeoutId);
		this.timeoutId = null;
		this.clearPendingAffect();
		if (this.decayTimeoutId) clearTimeout(this.decayTimeoutId);
		this.decayTimeoutId = null;
		this.heldUntil = 0;

		this.turnActivity = 'idle';
		this.micListening = false;
		this.voiceSpeaking = false;
		this.composerFocused = false;
		this.affect = neutralAffect();
		this.mouth.reset();
		this.audioLevel?.dispose();
		this.audioLevel = null;
	}

	private applyAffect(input: AffectInput) {
		const now = Date.now();
		this.affect = {
			label: input.label,
			confidence: input.confidence,
			moodScore: input.moodScore,
			since: now
		};
		this.heldUntil = now + HOLD_MS;
		this.armDecay();
	}

	private armDecay() {
		if (this.decayTimeoutId) clearTimeout(this.decayTimeoutId);
		this.decayTimeoutId = setTimeout(() => {
			this.decayTimeoutId = null;
			this.clearPendingAffect();
			this.heldUntil = 0;
			this.affect = neutralAffect(Date.now());
		}, DECAY_MS);
	}

	private clearPendingAffect() {
		this.pendingAffect = null;
		if (this.holdTimeoutId) clearTimeout(this.holdTimeoutId);
		this.holdTimeoutId = null;
	}
}

export const uiStore = new UIStore();

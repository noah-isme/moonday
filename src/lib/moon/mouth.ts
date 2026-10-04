/** Mouth-opening envelope driven by streamed tokens or speech boundaries. Pure, no DOM. */

const DECAY_PER_FRAME = 0.86;
const FRAME_MS = 16.7;

export class MouthEnvelope {
	private level = 0;
	private lastSampleAt: number | null = null;
	lastPulseAt = 0;

	/** Raise the level to at least `v` (max, never additive). */
	pulse(v: number, now: number = Date.now()): void {
		this.sample(now);
		this.level = Math.max(this.level, v);
		this.lastPulseAt = now;
	}

	/** Current level, decayed by elapsed time since the last sample. */
	sample(now: number = Date.now()): number {
		if (this.lastSampleAt !== null && now > this.lastSampleAt) {
			this.level *= Math.pow(DECAY_PER_FRAME, (now - this.lastSampleAt) / FRAME_MS);
		}
		this.lastSampleAt = now;
		return this.level;
	}

	reset(): void {
		this.level = 0;
		this.lastSampleAt = null;
		this.lastPulseAt = 0;
	}
}

/** Pulse strength for a streamed token; sentence-ending punctuation is lower so the mouth closes. */
export function pulseForToken(text: string): number {
	const trimmed = text.trim();
	if (/[.,?!]\s*$/.test(text)) return 0.2;
	return 0.35 + Math.min(0.5, trimmed.length * 0.06);
}

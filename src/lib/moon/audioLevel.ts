/**
 * Kokoro lip-sync amplitude, decoded offline from the audio Blob. Pure: no Svelte, no live
 * AudioContext, and the playback element is never touched. The envelope is read back by the
 * element's `currentTime`, so the moon mouth follows the audio without a user gesture.
 */

/** Structurally identical to `AudioLevelSource` in `src/lib/stores/ui.svelte.ts`. */
export type AudioLevelSource = { sample(): number; dispose(): void };

const DECODE_SAMPLE_RATE = 24_000;
const NORMALISE_PERCENTILE = 0.95;

type OfflineAudioContextCtor = new (
	numberOfChannels: number,
	length: number,
	sampleRate: number
) => { decodeAudioData(data: ArrayBuffer): Promise<AudioBuffer> };

/**
 * Decode `blob` once and return a per-window RMS envelope normalised to `[0, 1]` by its
 * 95th-percentile RMS. Returns `null` when decoding is unavailable, fails, or yields no audio.
 */
export async function buildAmplitudeEnvelope(
	blob: Blob,
	windowsPerSecond = 50
): Promise<Float32Array | null> {
	const Ctor = (globalThis as { OfflineAudioContext?: OfflineAudioContextCtor })
		.OfflineAudioContext;
	if (typeof Ctor !== 'function') return null;

	let buffer: AudioBuffer;
	try {
		const bytes = await blob.arrayBuffer();
		// The context length is irrelevant for decoding; it is never rendered.
		const ctx = new Ctor(1, 1, DECODE_SAMPLE_RATE);
		buffer = await ctx.decodeAudioData(bytes);
	} catch {
		return null;
	}

	const channels = buffer?.numberOfChannels ?? 0;
	const length = buffer?.length ?? 0;
	const sampleRate = buffer?.sampleRate ?? 0;
	if (!channels || !length || !sampleRate || !(windowsPerSecond > 0)) return null;

	const channelData: Float32Array[] = [];
	for (let c = 0; c < channels; c++) channelData.push(buffer.getChannelData(c));

	const windowSize = Math.max(1, Math.round(sampleRate / windowsPerSecond));
	const windowCount = Math.ceil(length / windowSize);
	const envelope = new Float32Array(windowCount);

	for (let w = 0; w < windowCount; w++) {
		const start = w * windowSize;
		const end = Math.min(length, start + windowSize);
		let sumSquares = 0;
		for (let i = start; i < end; i++) {
			let mixed = 0;
			for (let c = 0; c < channels; c++) mixed += channelData[c][i];
			mixed /= channels;
			sumSquares += mixed * mixed;
		}
		envelope[w] = Math.sqrt(sumSquares / (end - start));
	}

	const sorted = Float32Array.from(envelope).sort();
	const reference =
		sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * NORMALISE_PERCENTILE))];
	if (!(reference > 0)) {
		envelope.fill(0);
		return envelope;
	}
	for (let w = 0; w < windowCount; w++) {
		envelope[w] = Math.min(1, Math.max(0, envelope[w] / reference));
	}
	return envelope;
}

/**
 * An `AudioLevelSource` that reads `envelope` at `getTime()` seconds. A NaN or negative time
 * (for example a paused element) samples 0, as does a disposed source.
 */
export function envelopeSource(
	envelope: Float32Array,
	windowsPerSecond: number,
	getTime: () => number
): AudioLevelSource {
	let alive = true;
	return {
		sample() {
			if (!alive || envelope.length === 0) return 0;
			const time = getTime();
			if (Number.isNaN(time) || time < 0) return 0;
			return envelope[Math.min(envelope.length - 1, Math.floor(time * windowsPerSecond))] ?? 0;
		},
		dispose() {
			alive = false;
		}
	};
}

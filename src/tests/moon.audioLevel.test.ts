import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildAmplitudeEnvelope, envelopeSource } from '$lib/moon/audioLevel';

const SAMPLE_RATE = 24_000;

function fakeBuffer(channels: Float32Array[], sampleRate = SAMPLE_RATE) {
	return {
		numberOfChannels: channels.length,
		length: channels[0]?.length ?? 0,
		sampleRate,
		duration: (channels[0]?.length ?? 0) / sampleRate,
		getChannelData: (c: number) => channels[c]
	};
}

function tone(seconds: number, hz = 440, amplitude = 0.3) {
	const data = new Float32Array(Math.round(seconds * SAMPLE_RATE));
	for (let i = 0; i < data.length; i++) {
		data[i] = amplitude * Math.sin((2 * Math.PI * hz * i) / SAMPLE_RATE);
	}
	return data;
}

function installOfflineContext(decode: (bytes: ArrayBuffer) => Promise<unknown>) {
	const decodeAudioData = vi.fn(decode);
	class MockOfflineAudioContext {
		constructor(
			public channels: number,
			public length: number,
			public sampleRate: number
		) {}
		decodeAudioData = decodeAudioData;
	}
	Object.defineProperty(globalThis, 'OfflineAudioContext', {
		configurable: true,
		value: MockOfflineAudioContext
	});
	return decodeAudioData;
}

const blob = () => new Blob(['audio'], { type: 'audio/wav' });

afterEach(() => {
	Reflect.deleteProperty(globalThis, 'OfflineAudioContext');
});

describe('buildAmplitudeEnvelope', () => {
	it('returns null when OfflineAudioContext is unavailable', async () => {
		expect(typeof (globalThis as { OfflineAudioContext?: unknown }).OfflineAudioContext).toBe(
			'undefined'
		);
		expect(await buildAmplitudeEnvelope(blob())).toBeNull();
	});

	it('returns null when decoding rejects', async () => {
		installOfflineContext(async () => {
			throw new DOMException('bad data', 'EncodingError');
		});
		expect(await buildAmplitudeEnvelope(blob())).toBeNull();
	});

	it('returns null for an empty buffer', async () => {
		installOfflineContext(async () => fakeBuffer([new Float32Array(0)]));
		expect(await buildAmplitudeEnvelope(blob())).toBeNull();
	});

	it('decodes the blob bytes once and yields about duration x 50 windows', async () => {
		const decode = installOfflineContext(async () => fakeBuffer([tone(1.5)]));
		const envelope = await buildAmplitudeEnvelope(blob());
		expect(decode).toHaveBeenCalledTimes(1);
		expect(decode.mock.calls[0][0]).toBeInstanceOf(ArrayBuffer);
		expect(envelope).not.toBeNull();
		expect(Math.abs(envelope!.length - 1.5 * 50)).toBeLessThanOrEqual(1);
	});

	it('maps silence to all zeros', async () => {
		installOfflineContext(async () => fakeBuffer([new Float32Array(SAMPLE_RATE)]));
		const envelope = await buildAmplitudeEnvelope(blob());
		expect(envelope).not.toBeNull();
		expect(envelope!.length).toBe(50);
		expect(Array.from(envelope!).every((v) => v === 0)).toBe(true);
	});

	it('normalises a quiet 440 Hz tone above 0.5 and clamps to [0, 1]', async () => {
		installOfflineContext(async () => fakeBuffer([tone(1, 440, 0.02)]));
		const envelope = await buildAmplitudeEnvelope(blob());
		expect(envelope).not.toBeNull();
		for (const v of envelope!) {
			expect(v).toBeGreaterThan(0.5);
			expect(v).toBeLessThanOrEqual(1);
		}
	});

	it('mixes channels and follows silence then tone', async () => {
		const left = new Float32Array(SAMPLE_RATE);
		left.set(tone(0.5), SAMPLE_RATE / 2);
		const right = new Float32Array(SAMPLE_RATE);
		right.set(tone(0.5, 220, 0.1), SAMPLE_RATE / 2);
		installOfflineContext(async () => fakeBuffer([left, right]));
		const envelope = await buildAmplitudeEnvelope(blob());
		expect(envelope).not.toBeNull();
		expect(envelope!.length).toBe(50);
		expect(Math.max(...envelope!.slice(0, 25))).toBe(0);
		expect(Math.min(...envelope!.slice(26))).toBeGreaterThan(0.5);
		expect(Math.max(...envelope!)).toBeLessThanOrEqual(1);
	});
});

describe('envelopeSource', () => {
	const envelope = Float32Array.from([0.1, 0.2, 0.3, 0.4]);

	it('indexes the envelope by time', () => {
		let time = 0;
		const source = envelopeSource(envelope, 50, () => time);
		expect(source.sample()).toBeCloseTo(0.1);
		time = 0.021;
		expect(source.sample()).toBeCloseTo(0.2);
		time = 0.065;
		expect(source.sample()).toBeCloseTo(0.4);
	});

	it('clamps past the end to the last window', () => {
		const source = envelopeSource(envelope, 50, () => 10);
		expect(source.sample()).toBeCloseTo(0.4);
	});

	it('returns 0 for NaN or negative time', () => {
		expect(envelopeSource(envelope, 50, () => NaN).sample()).toBe(0);
		expect(envelopeSource(envelope, 50, () => -1).sample()).toBe(0);
	});

	it('returns 0 after dispose', () => {
		const source = envelopeSource(envelope, 50, () => 0.03);
		expect(source.sample()).toBeCloseTo(0.2);
		source.dispose();
		expect(source.sample()).toBe(0);
	});
});

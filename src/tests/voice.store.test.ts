import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/environment', () => ({ browser: true }));

class MockMediaRecorder {
	static isTypeSupported = vi.fn().mockReturnValue(true);
	state: 'inactive' | 'recording' = 'inactive';
	ondataavailable: ((event: { data: Blob }) => void) | null = null;
	onstop: (() => Promise<void> | void) | null = null;
	constructor(
		public stream: MediaStream,
		public options?: MediaRecorderOptions
	) {}
	start = vi.fn(() => (this.state = 'recording'));
	stop = vi.fn(() => (this.state = 'inactive'));
}

class MockSpeechSynthesisUtterance {
	text: string;
	lang = '';
	rate = 1;
	pitch = 1;
	voice: SpeechSynthesisVoice | null = null;
	onstart: (() => void) | null = null;
	onend: (() => void) | null = null;
	onerror: ((event: { error: string }) => void) | null = null;
	onboundary: ((event: { name: string; charLength?: number }) => void) | null = null;
	constructor(text: string) {
		this.text = text;
	}
}

type VoiceStoreInternals = {
	recorder: MockMediaRecorder | null;
	currentAudio: HTMLAudioElement | null;
};

const mockSpeechSynthesis = {
	speak: vi.fn(),
	cancel: vi.fn(),
	getVoices: vi.fn().mockReturnValue([])
};

const mockTrackStop = vi.fn();
const mockStream = {
	getTracks: () => [{ stop: mockTrackStop }],
	active: true,
	id: 'mock-stream-id',
	onaddtrack: null,
	onremovetrack: null,
	addTrack: vi.fn(),
	removeTrack: vi.fn(),
	clone: vi.fn(),
	getAudioTracks: vi.fn().mockReturnValue([]),
	getVideoTracks: vi.fn().mockReturnValue([]),
	getTrackById: vi.fn(),
	addEventListener: vi.fn(),
	removeEventListener: vi.fn(),
	dispatchEvent: vi.fn()
} as unknown as MediaStream;
let mockGetUserMedia: ReturnType<typeof vi.fn>;

Object.defineProperty(globalThis, 'window', {
	configurable: true,
	value: { speechSynthesis: mockSpeechSynthesis }
});
globalThis.localStorage = {
	getItem: () => null,
	setItem: () => {},
	clear: () => {},
	removeItem: () => {},
	key: () => null,
	length: 0
};
globalThis.SpeechSynthesisUtterance =
	MockSpeechSynthesisUtterance as typeof SpeechSynthesisUtterance;

describe('VoiceStore', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		const { uiStore } = await import('../lib/stores/ui.svelte');
		uiStore.reset();
		mockGetUserMedia = vi.fn().mockResolvedValue(mockStream);
		Object.defineProperty(globalThis, 'navigator', {
			configurable: true,
			value: { language: 'en-US', mediaDevices: { getUserMedia: mockGetUserMedia } }
		});
		Object.defineProperty(globalThis, 'MediaRecorder', {
			configurable: true,
			value: MockMediaRecorder
		});
		globalThis.fetch = vi
			.fn()
			.mockResolvedValue({ ok: true, json: async () => ({ text: 'Recorded words' }) });
	});

	afterEach(() => {
		Reflect.deleteProperty(globalThis, 'MediaRecorder');
	});

	it('uses MediaRecorder when microphone recording is available', async () => {
		const { VoiceStore } = await import('../lib/stores/voice.svelte');
		const store = new VoiceStore();
		expect(store.isSupported).toBe(true);
		await store.startListening();
		expect(mockGetUserMedia).toHaveBeenCalledWith({ audio: true });
		expect(store.recognitionState).toBe('listening');
		expect((store as unknown as VoiceStoreInternals).recorder).toBeInstanceOf(MockMediaRecorder);
	});

	it('posts the stopped recording and exposes an editable transcript', async () => {
		const { VoiceStore } = await import('../lib/stores/voice.svelte');
		const store = new VoiceStore();
		const onTranscriptChange = vi.fn();
		store.onTranscriptChange = onTranscriptChange;
		await store.startListening();
		const recorder = (store as unknown as VoiceStoreInternals).recorder;
		expect(recorder).toBeInstanceOf(MockMediaRecorder);
		if (!recorder) throw new Error('Expected recorder to be initialized.');
		store.stopListening();
		recorder.ondataavailable?.({ data: new Blob(['audio'], { type: 'audio/webm' }) });
		await recorder.onstop?.();
		expect(globalThis.fetch).toHaveBeenCalledWith(
			'/api/transcribe',
			expect.objectContaining({ method: 'POST' })
		);
		expect(store.transcript).toBe('Recorded words');
		expect(onTranscriptChange).toHaveBeenCalledWith('Recorded words');
		expect(mockTrackStop).toHaveBeenCalled();
	});

	it('reports a microphone permission failure without leaving the recorder stuck', async () => {
		mockGetUserMedia.mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
		const { VoiceStore } = await import('../lib/stores/voice.svelte');
		const store = new VoiceStore();
		await store.startListening();
		expect(store.isListening).toBe(false);
		expect(store.recognitionState).toBe('idle');
		expect(store.errorMessage).toContain('Microphone access was denied');
	});

	it('keeps the full reply available for speech output', async () => {
		const { VoiceStore } = await import('../lib/stores/voice.svelte');
		const store = new VoiceStore();
		store.speak('One. Two. Three. Four.');
		const utterance = mockSpeechSynthesis.speak.mock.calls.at(-1)?.[0] as
			MockSpeechSynthesisUtterance | undefined;
		expect(utterance).toBeDefined();
		expect(utterance!.text).toBe('One. Two. Three. Four.');
	});

	it('uses the same-origin local speech route for English when audio playback is available', async () => {
		class MockAudio {
			onended: (() => void) | null = null;
			onerror: (() => void) | null = null;
			currentTime = 0;
			play = vi.fn().mockResolvedValue(undefined);
			pause = vi.fn();
			constructor(public source: string) {}
		}
		Object.defineProperty(globalThis, 'Audio', {
			configurable: true,
			value: MockAudio
		});
		Object.assign(globalThis.URL, {
			createObjectURL: vi.fn().mockReturnValue('blob:moonday-audio'),
			revokeObjectURL: vi.fn()
		});
		globalThis.fetch = vi.fn().mockResolvedValue({
			ok: true,
			blob: async () => new Blob(['audio'], { type: 'audio/wav' })
		});

		const { VoiceStore } = await import('../lib/stores/voice.svelte');
		const store = new VoiceStore();
		await store.speak('Hello from local MOONDAY.');

		expect(globalThis.fetch).toHaveBeenCalledWith(
			'/api/speech',
			expect.objectContaining({ method: 'POST' })
		);
		expect((store as unknown as VoiceStoreInternals).currentAudio).toBeInstanceOf(MockAudio);
		Reflect.deleteProperty(globalThis, 'Audio');
	});

	it('does not report expected speech cancellation as a playback failure', async () => {
		const { VoiceStore } = await import('../lib/stores/voice.svelte');
		const store = new VoiceStore();
		store.speak('Hello there.');
		const utterance = mockSpeechSynthesis.speak.mock.calls.at(-1)?.[0] as
			MockSpeechSynthesisUtterance | undefined;
		expect(utterance).toBeDefined();
		expect(utterance!.onerror).toBeDefined();
		utterance!.onerror!({ error: 'canceled' });
		expect(store.errorMessage).toBeNull();
	});

	it('pulses the moon mouth on speech word boundaries without an AudioContext', async () => {
		expect(typeof (globalThis as { AudioContext?: unknown }).AudioContext).toBe('undefined');
		const { VoiceStore } = await import('../lib/stores/voice.svelte');
		const { uiStore } = await import('../lib/stores/ui.svelte');
		const store = new VoiceStore();
		store.speak('Hello there.');
		const utterance = mockSpeechSynthesis.speak.mock.calls.at(-1)?.[0] as
			MockSpeechSynthesisUtterance | undefined;
		expect(utterance?.onboundary).toBeTypeOf('function');

		const pulse = vi.spyOn(uiStore.mouth, 'pulse');
		expect(() => utterance!.onboundary!({ name: 'word', charLength: 5 })).not.toThrow();
		expect(pulse).toHaveBeenLastCalledWith(0.8);
		expect(uiStore.mouth.sample()).toBeGreaterThan(0.5);

		utterance!.onboundary!({ name: 'sentence' });
		expect(pulse).toHaveBeenLastCalledWith(0.3);
		pulse.mockRestore();
	});

	describe('Kokoro lip-sync envelope', () => {
		const SAMPLE_RATE = 24_000;

		class LipSyncAudio {
			static instances: LipSyncAudio[] = [];
			onended: (() => void) | null = null;
			onerror: (() => void) | null = null;
			onplay: (() => void) | null = null;
			currentTime = 0;
			paused = true;
			play = vi.fn(async () => {
				this.paused = false;
				this.onplay?.();
			});
			pause = vi.fn(() => {
				this.paused = true;
			});
			constructor(public source: string) {
				LipSyncAudio.instances.push(this);
			}
		}

		/** One second: silence for the first half, a 440 Hz tone for the second. */
		function halfToneBuffer() {
			const data = new Float32Array(SAMPLE_RATE);
			for (let i = SAMPLE_RATE / 2; i < SAMPLE_RATE; i++) {
				data[i] = 0.2 * Math.sin((2 * Math.PI * 440 * i) / SAMPLE_RATE);
			}
			return {
				numberOfChannels: 1,
				length: data.length,
				sampleRate: SAMPLE_RATE,
				duration: 1,
				getChannelData: () => data
			};
		}

		let decodeAudioData: ReturnType<typeof vi.fn>;

		function installOfflineContext() {
			decodeAudioData = vi.fn(async () => halfToneBuffer());
			class MockOfflineAudioContext {
				decodeAudioData = decodeAudioData;
			}
			Object.defineProperty(globalThis, 'OfflineAudioContext', {
				configurable: true,
				value: MockOfflineAudioContext
			});
		}

		const flush = async () => {
			for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
		};

		// Two sentences that exceed one 280-character chunk, so Kokoro plays two chunks.
		const longReply = `${'Hello from the first local MOONDAY chunk '.repeat(5).trim()}. ${'And this is the second spoken chunk for the moon '.repeat(4).trim()}.`;

		beforeEach(() => {
			LipSyncAudio.instances = [];
			Object.defineProperty(globalThis, 'Audio', { configurable: true, value: LipSyncAudio });
			Object.assign(globalThis.URL, {
				createObjectURL: vi.fn().mockReturnValue('blob:moonday-audio'),
				revokeObjectURL: vi.fn()
			});
			globalThis.fetch = vi.fn().mockImplementation(async () => ({
				ok: true,
				blob: async () => new Blob(['audio'], { type: 'audio/wav' })
			}));
		});

		afterEach(() => {
			Reflect.deleteProperty(globalThis, 'Audio');
			Reflect.deleteProperty(globalThis, 'OfflineAudioContext');
		});

		it('leaves the Kokoro path unchanged and audioLevel null without OfflineAudioContext', async () => {
			const { VoiceStore } = await import('../lib/stores/voice.svelte');
			const { uiStore } = await import('../lib/stores/ui.svelte');
			const store = new VoiceStore();
			await store.speak('Hello from local MOONDAY.');
			await flush();
			const [audio] = LipSyncAudio.instances;
			expect(audio.play).toHaveBeenCalledTimes(1);
			expect(store.isSpeaking).toBe(true);
			expect((store as unknown as VoiceStoreInternals).currentAudio).toBe(audio);
			expect(uiStore.audioLevel).toBeNull();
		});

		it('follows currentTime once decoded, closes while paused, and clears on end', async () => {
			installOfflineContext();
			const { VoiceStore } = await import('../lib/stores/voice.svelte');
			const { uiStore } = await import('../lib/stores/ui.svelte');
			const store = new VoiceStore();
			await store.speak('Hello from local MOONDAY.');
			const [audio] = LipSyncAudio.instances;
			expect(audio.play).toHaveBeenCalledTimes(1);
			await flush();
			expect(decodeAudioData).toHaveBeenCalledTimes(1);
			expect(uiStore.audioLevel).not.toBeNull();

			audio.currentTime = 0.2;
			expect(uiStore.audioLevel!.sample()).toBe(0);
			audio.currentTime = 0.8;
			expect(uiStore.audioLevel!.sample()).toBeGreaterThan(0.5);
			audio.paused = true;
			expect(uiStore.audioLevel!.sample()).toBe(0);
			audio.paused = false;

			const source = uiStore.audioLevel!;
			audio.onended?.();
			expect(uiStore.audioLevel).toBeNull();
			expect(source.sample()).toBe(0);
		});

		it('keeps playback unaffected when decoding rejects', async () => {
			installOfflineContext();
			decodeAudioData.mockImplementation(async () => {
				throw new DOMException('bad data', 'EncodingError');
			});
			const { VoiceStore } = await import('../lib/stores/voice.svelte');
			const { uiStore } = await import('../lib/stores/ui.svelte');
			const store = new VoiceStore();
			await store.speak('Hello from local MOONDAY.');
			await flush();
			const [audio] = LipSyncAudio.instances;
			expect(audio.play).toHaveBeenCalledTimes(1);
			expect(store.isSpeaking).toBe(true);
			expect(store.errorMessage).toBeNull();
			expect(uiStore.audioLevel).toBeNull();
		});

		it('disposes and clears the source when speech is stopped mid-chunk', async () => {
			installOfflineContext();
			const { VoiceStore } = await import('../lib/stores/voice.svelte');
			const { uiStore } = await import('../lib/stores/ui.svelte');
			const store = new VoiceStore();
			await store.speak('Hello from local MOONDAY.');
			await flush();
			const source = uiStore.audioLevel;
			expect(source).not.toBeNull();
			LipSyncAudio.instances[0].currentTime = 0.8;
			const dispose = vi.spyOn(source!, 'dispose');

			store.stopSpeaking();
			expect(dispose).toHaveBeenCalled();
			expect(uiStore.audioLevel).toBeNull();
			expect(source!.sample()).toBe(0);
		});

		it('ignores a late decode for a superseded chunk', async () => {
			installOfflineContext();
			let resolveFirst: (buffer: unknown) => void = () => {};
			decodeAudioData.mockImplementationOnce(
				() => new Promise((resolve) => (resolveFirst = resolve))
			);
			const { VoiceStore } = await import('../lib/stores/voice.svelte');
			const { uiStore } = await import('../lib/stores/ui.svelte');
			const store = new VoiceStore();
			await store.speak(longReply);
			await flush();
			const [first] = LipSyncAudio.instances;
			expect(uiStore.audioLevel).toBeNull();

			first.onended?.();
			await flush();
			const second = LipSyncAudio.instances[1];
			expect(second).toBeDefined();
			expect((store as unknown as VoiceStoreInternals).currentAudio).toBe(second);
			const current = uiStore.audioLevel;
			expect(current).not.toBeNull();

			resolveFirst(halfToneBuffer());
			await flush();
			expect(uiStore.audioLevel).toBe(current);
			second.currentTime = 0.8;
			expect(uiStore.audioLevel!.sample()).toBeGreaterThan(0.5);
		});
	});
});

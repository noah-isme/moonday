import { describe, expect, it } from 'vitest';
import { EMOTION_LABELS, EMOTION_PALETTE } from '$lib/emotion/palette';
import {
	BASE,
	EMOTIONS,
	NUMERIC_KEYS,
	PERSONA_MODIFIERS,
	breathCurve,
	browPath,
	computeTargets,
	confidenceWeight,
	eyePath,
	hexToRgb,
	mouthPath,
	rgbString
} from '$lib/moon/expressions';

describe('moon expressions', () => {
	it('defines all 12 labels with the palette glow', () => {
		expect(NUMERIC_KEYS).toHaveLength(22);
		for (const label of EMOTION_LABELS) {
			expect(EMOTIONS[label].glow).toBe(EMOTION_PALETTE[label].hex);
		}
	});

	it('confidence weight ramps 0.4 to 0.85 and is 0 for neutral', () => {
		expect(confidenceWeight('happy', 0.4)).toBe(0);
		expect(confidenceWeight('happy', 0.1)).toBe(0);
		expect(confidenceWeight('happy', 0.85)).toBeCloseTo(1, 10);
		expect(confidenceWeight('happy', 1)).toBe(1);
		expect(confidenceWeight('happy', 0.625)).toBeCloseTo(0.5, 10);
		expect(confidenceWeight('neutral', 0.99)).toBe(0);
	});

	it('at weight 0 params equal BASE for every label', () => {
		for (const label of EMOTION_LABELS) {
			const { params, discrete } = computeTargets('idle', label, 0.4);
			for (const k of NUMERIC_KEYS) expect(params[k]).toBeCloseTo(BASE[k], 10);
			expect(discrete).toEqual({ blink: BASE.blink, blinkMs: BASE.blinkMs, sparkle: 'none' });
		}
	});

	it('unknown labels fall back to neutral', () => {
		const a = computeTargets('idle', 'bogus', 1);
		const b = computeTargets('idle', 'neutral', 1);
		expect(a).toEqual(b);
	});

	it('listening modifiers', () => {
		const { params, activityWeights } = computeTargets('listening', 'neutral', 0.5);
		expect(params.gazeY).toBe(0.55);
		expect(params.browOp).toBeGreaterThanOrEqual(0.55);
		expect(activityWeights).toEqual({ listening: 1, thinking: 0, speaking: 0 });
	});

	it('thinking modifiers', () => {
		const { params, activityWeights } = computeTargets('thinking', 'neutral', 0.5);
		expect(params.gazeX).toBe(0.55);
		expect(params.gazeY).toBe(-0.65);
		expect(params.mouth).toBeCloseTo(BASE.mouth * 0.3, 10);
		expect(activityWeights.thinking).toBe(1);
	});

	it('speaking scales mouth by 0.6', () => {
		const { params, activityWeights } = computeTargets('speaking', 'neutral', 0.5);
		expect(params.mouth).toBeCloseTo(BASE.mouth * 0.6, 10);
		expect(activityWeights.speaking).toBe(1);
	});

	it('discrete params switch only when weight > 0.5', () => {
		// conf 0.625 -> weight exactly 0.5 -> not strong
		expect(computeTargets('idle', 'happy', 0.625).discrete.sparkle).toBe('none');
		expect(computeTargets('idle', 'happy', 0.7).discrete.sparkle).toBe('twinkle');
		expect(computeTargets('idle', 'tired', 0.9).discrete.blinkMs).toBe(380);
		expect(computeTargets('idle', 'tired', 0.5).discrete.blinkMs).toBe(BASE.blinkMs);
	});

	it('glow colour blends toward the emotion at full weight', () => {
		expect(computeTargets('idle', 'happy', 1).glowRgb).toEqual(hexToRgb('#f6c453'));
		expect(rgbString([1.4, 2.6, 3])).toBe('rgb(1,3,3)');
	});

	it('path helpers return path strings', () => {
		expect(eyePath(36, 47, 0.8, 0.1).startsWith('M')).toBe(true);
		expect(browPath(30, 41, 38, 37).startsWith('M')).toBe(true);
		expect(mouthPath(50, 60, 5.6, 0.3, 0.2).startsWith('M')).toBe(true);
		expect(breathCurve(0)).toBeCloseTo(0, 10);
		expect(breathCurve(0.4)).toBeCloseTo(1, 10);
	});
});

describe('computeTargets options', () => {
	it('each persona differs from BASE only in its own keys at weight 0', () => {
		for (const [persona, mod] of Object.entries(PERSONA_MODIFIERS)) {
			const { params, discrete } = computeTargets('idle', 'neutral', 0, { persona });
			for (const k of NUMERIC_KEYS) {
				const expected = (mod as Record<string, unknown>)[k] ?? BASE[k];
				expect(params[k], `${persona}.${k}`).toBeCloseTo(expected as number, 10);
			}
			expect(discrete.blink).toEqual(mod.blink ?? BASE.blink);
			expect(discrete.blinkMs).toBe(BASE.blinkMs);
			expect(discrete.sparkle).toBe('none');
		}
		expect(PERSONA_MODIFIERS.friendly).toEqual({});
		expect(computeTargets('idle', 'neutral', 0, { persona: 'calm' }).params.bpm).toBe(7);
		expect(computeTargets('idle', 'neutral', 0, { persona: 'sarcastic' }).params.asym).toBe(0.35);
	});

	it('unknown or missing persona behaves like friendly', () => {
		const friendly = computeTargets('listening', 'sad', 0.7, { persona: 'friendly' });
		expect(computeTargets('listening', 'sad', 0.7, { persona: 'nobody' })).toEqual(friendly);
		expect(computeTargets('listening', 'sad', 0.7, { persona: 'toString' })).toEqual(friendly);
		expect(computeTargets('listening', 'sad', 0.7)).toEqual(friendly);
	});

	it('a strong emotion still dominates the persona baseline', () => {
		const calmHappy = computeTargets('idle', 'happy', 1, { persona: 'calm' });
		expect(calmHappy.params.bpm).toBe(EMOTIONS.happy.p.bpm);
		expect(calmHappy.discrete.sparkle).toBe('twinkle');
	});

	it('breathing sets bpm 6 and guide 1 for any label', () => {
		for (const label of EMOTION_LABELS) {
			for (const confidence of [0, 0.6, 1]) {
				const { params } = computeTargets('idle', label, confidence, {
					breathing: true,
					persona: 'silent_listener'
				});
				expect(params.bpm).toBe(6);
				expect(params.guide).toBe(1);
				expect(params.depth).toBeCloseTo(BASE.depth * 1.8, 10);
				expect(params.bob).toBe(0);
			}
		}
	});

	it('gentle removes sparkle, halves bob and caps glow at BASE', () => {
		for (const label of ['happy', 'motivated'] as const) {
			const loud = computeTargets('idle', label, 1);
			const quiet = computeTargets('idle', label, 1, { gentle: true });
			expect(loud.discrete.sparkle).toBe('twinkle');
			expect(quiet.discrete.sparkle).toBe('none');
			expect(quiet.params.bob).toBeCloseTo(loud.params.bob * 0.5, 10);
			expect(quiet.params.glowAmt).toBeLessThanOrEqual(BASE.glowAmt);
		}
	});
});

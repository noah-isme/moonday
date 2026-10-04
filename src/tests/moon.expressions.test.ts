import { describe, expect, it } from 'vitest';
import { EMOTION_LABELS, EMOTION_PALETTE } from '$lib/emotion/palette';
import {
	BASE,
	EMOTIONS,
	NUMERIC_KEYS,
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

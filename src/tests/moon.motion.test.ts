import { describe, expect, it } from 'vitest';
import { MoonSpring } from '$lib/moon/spring';
import { MouthEnvelope, pulseForToken } from '$lib/moon/mouth';

describe('MoonSpring', () => {
	it('converges to its target', () => {
		const s = new MoonSpring(0);
		s.target = 1;
		for (let i = 0; i < 400; i++) s.step(1);
		expect(s.value).toBeCloseTo(1, 3);
	});

	it('snap jumps to target and zeroes velocity', () => {
		const s = new MoonSpring(0);
		s.target = 5;
		s.step(3);
		expect(s.velocity).not.toBe(0);
		s.snap();
		expect(s.value).toBe(5);
		expect(s.velocity).toBe(0);
	});

	it('fractional and large steps stay finite', () => {
		const s = new MoonSpring(0, 0.42, 0.52);
		s.target = 1;
		s.step(0.25);
		s.step(4);
		expect(Number.isFinite(s.value)).toBe(true);
	});
});

describe('MouthEnvelope', () => {
	it('pulse takes the max', () => {
		const m = new MouthEnvelope();
		m.pulse(0.8, 1000);
		m.pulse(0.3, 1000);
		expect(m.sample(1000)).toBeCloseTo(0.8, 10);
		m.pulse(0.9, 1000);
		expect(m.sample(1000)).toBeCloseTo(0.9, 10);
		expect(m.lastPulseAt).toBe(1000);
	});

	it('decays monotonically at .86 per 16.7 ms', () => {
		const m = new MouthEnvelope();
		m.pulse(1, 0);
		expect(m.sample(16.7)).toBeCloseTo(0.86, 5);
		let prev = 1;
		for (let t = 50; t <= 500; t += 50) {
			const v = m.sample(t);
			expect(v).toBeLessThan(prev);
			prev = v;
		}
	});

	it('pulseForToken ranges', () => {
		expect(pulseForToken('a')).toBeCloseTo(0.41, 10);
		expect(pulseForToken('internationalization')).toBeCloseTo(0.85, 10);
		expect(pulseForToken('')).toBeCloseTo(0.35, 10);
		expect(pulseForToken('end.')).toBeLessThan(pulseForToken('end'));
		expect(pulseForToken('why? ')).toBeLessThan(0.35);
	});
});

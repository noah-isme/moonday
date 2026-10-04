/**
 * Moon expression data and pure geometry helpers, ported from
 * .plans/emotional-moon/prototype.html. No Svelte or DOM imports.
 */
import { EMOTION_PALETTE, isEmotionLabel, type EmotionLabel } from '$lib/emotion/palette';

export type MoonActivity = 'idle' | 'listening' | 'thinking' | 'speaking';
export type Sparkle = 'none' | 'drift' | 'twinkle' | 'rise';
export type Rgb = [number, number, number];

export const NUMERIC_KEYS = [
	'eyeOpen',
	'eyeSmile',
	'brow',
	'worry',
	'asym',
	'browOp',
	'mouth',
	'mouthW',
	'mouthBase',
	'cheek',
	'tilt',
	'gazeX',
	'gazeY',
	'scale',
	'bpm',
	'depth',
	'bob',
	'bobHz',
	'glowAmt',
	'glowSize',
	'guide',
	'stars'
] as const;

export type NumericKey = (typeof NUMERIC_KEYS)[number];
export type MoonParams = Record<NumericKey, number>;

export interface DiscreteParams {
	blink: [number, number];
	blinkMs: number;
	sparkle: Sparkle;
}

export interface EmotionExpression {
	glow: string;
	blink?: [number, number];
	blinkMs?: number;
	sparkle?: Sparkle;
	p: Partial<MoonParams>;
}

export const BASE: MoonParams & { glow: string } & DiscreteParams = {
	eyeOpen: 0.78,
	eyeSmile: 0.15,
	brow: 0,
	worry: 0,
	asym: 0,
	browOp: 0.3,
	mouth: 0.3,
	mouthW: 5.6,
	mouthBase: 0,
	cheek: 0.2,
	tilt: 0,
	gazeX: 0,
	gazeY: 0,
	scale: 1,
	bpm: 10,
	depth: 0.018,
	bob: 1.2,
	bobHz: 0.16,
	glowAmt: 0.5,
	glowSize: 1,
	guide: 0,
	stars: 1,
	glow: '#c9d6d2',
	blink: [3, 6],
	blinkMs: 150,
	sparkle: 'none'
};

const glow = (label: EmotionLabel) => EMOTION_PALETTE[label].hex;

export const EMOTIONS: Record<EmotionLabel, EmotionExpression> = {
	neutral: { glow: glow('neutral'), p: {} },
	calm: {
		glow: glow('calm'),
		blink: [4, 7],
		blinkMs: 230,
		sparkle: 'drift',
		p: {
			eyeOpen: 0.4,
			eyeSmile: 0.3,
			browOp: 0.2,
			mouth: 0.42,
			mouthW: 5.2,
			bpm: 7,
			depth: 0.02,
			bob: 0.9,
			bobHz: 0.11,
			glowAmt: 0.55
		}
	},
	happy: {
		glow: glow('happy'),
		blink: [2.5, 4.5],
		sparkle: 'twinkle',
		p: {
			eyeOpen: 0.06,
			eyeSmile: 1,
			brow: -0.8,
			browOp: 0.25,
			mouth: 0.95,
			mouthW: 7,
			mouthBase: 0.16,
			cheek: 0.75,
			bpm: 14,
			depth: 0.022,
			bob: 2.2,
			bobHz: 0.3,
			glowAmt: 0.8,
			glowSize: 1.12
		}
	},
	hopeful: {
		glow: glow('hopeful'),
		blink: [3, 5],
		sparkle: 'rise',
		p: {
			eyeOpen: 0.88,
			eyeSmile: 0.3,
			brow: -1.6,
			browOp: 0.5,
			gazeY: -0.75,
			gazeX: 0.15,
			mouth: 0.55,
			cheek: 0.35,
			bpm: 11,
			depth: 0.02,
			bob: 1.6,
			bobHz: 0.2,
			glowAmt: 0.65,
			glowSize: 1.05
		}
	},
	tired: {
		glow: glow('tired'),
		blink: [5, 8],
		blinkMs: 380,
		p: {
			eyeOpen: 0.26,
			eyeSmile: -0.3,
			brow: 0.6,
			browOp: 0.2,
			mouth: 0.08,
			mouthW: 4.8,
			cheek: 0.1,
			gazeY: 0.45,
			bpm: 6,
			depth: 0.016,
			bob: 0.35,
			bobHz: 0.08,
			glowAmt: 0.3,
			glowSize: 0.9,
			stars: 0.55
		}
	},
	confused: {
		glow: glow('confused'),
		blink: [2, 4],
		p: {
			eyeOpen: 0.92,
			eyeSmile: 0,
			asym: 0.95,
			browOp: 0.7,
			mouth: -0.06,
			mouthW: 4.2,
			tilt: 8,
			gazeX: 0.35,
			gazeY: -0.2,
			bob: 1,
			glowAmt: 0.55
		}
	},
	anxious: {
		glow: glow('anxious'),
		blink: [4, 7],
		blinkMs: 210,
		p: {
			eyeOpen: 0.55,
			eyeSmile: 0.15,
			worry: 0.35,
			browOp: 0.5,
			mouth: 0.24,
			mouthW: 5.2,
			cheek: 0.15,
			bpm: 6,
			depth: 0.03,
			bob: 0.4,
			bobHz: 0.1,
			glowAmt: 0.6,
			glowSize: 1.05,
			guide: 1,
			stars: 0.85
		}
	},
	sad: {
		glow: glow('sad'),
		blink: [4, 6],
		blinkMs: 230,
		p: {
			eyeOpen: 0.64,
			eyeSmile: 0,
			brow: -0.4,
			worry: 1.05,
			browOp: 0.75,
			mouth: -0.32,
			mouthW: 4.6,
			cheek: 0,
			tilt: 3,
			gazeY: 0.55,
			scale: 1.03,
			bpm: 8,
			bob: 0.6,
			bobHz: 0.1,
			glowAmt: 0.5
		}
	},
	angry: {
		glow: glow('angry'),
		blink: [3, 5],
		p: {
			eyeOpen: 0.8,
			eyeSmile: 0,
			brow: 0.5,
			browOp: 0.45,
			mouth: 0.02,
			mouthW: 5.2,
			cheek: 0,
			bpm: 9,
			depth: 0.014,
			bob: 0,
			glowAmt: 0.4,
			glowSize: 0.95
		}
	},
	overwhelmed: {
		glow: glow('overwhelmed'),
		blink: [4, 7],
		blinkMs: 210,
		p: {
			eyeOpen: 0.55,
			eyeSmile: 0.15,
			worry: 0.45,
			browOp: 0.45,
			mouth: 0.2,
			mouthW: 4.8,
			bpm: 6,
			depth: 0.028,
			bob: 0.3,
			bobHz: 0.09,
			glowAmt: 0.45,
			glowSize: 0.84,
			guide: 1,
			stars: 0.18
		}
	},
	lonely: {
		glow: glow('lonely'),
		blink: [3, 5],
		p: {
			eyeOpen: 0.72,
			eyeSmile: 0.35,
			worry: 0.2,
			browOp: 0.4,
			mouth: 0.45,
			mouthW: 5.2,
			cheek: 0.45,
			tilt: -4,
			scale: 1.07,
			bpm: 9,
			bob: 0.9,
			glowAmt: 0.72,
			glowSize: 1.15
		}
	},
	motivated: {
		glow: glow('motivated'),
		blink: [2, 4],
		sparkle: 'twinkle',
		p: {
			eyeOpen: 1,
			eyeSmile: 0.3,
			brow: -1,
			browOp: 0.5,
			mouth: 0.75,
			mouthW: 6.6,
			mouthBase: 0.08,
			cheek: 0.4,
			bpm: 16,
			depth: 0.02,
			bob: 2.4,
			bobHz: 0.42,
			glowAmt: 0.8,
			glowSize: 1.1
		}
	}
};

export const ACTIVITIES: Record<MoonActivity, { label: string; color: string }> = {
	idle: { label: 'Idle', color: '#a9beb9' },
	listening: { label: 'Listening', color: '#5fd3e8' },
	thinking: { label: 'Thinking', color: '#8b7bdd' },
	speaking: { label: 'Speaking', color: '#f5d48f' }
};

export interface MoonTargets {
	params: MoonParams;
	glowRgb: Rgb;
	discrete: DiscreteParams;
	activityWeights: { listening: number; thinking: number; speaking: number };
}

/* ---------- small math helpers ---------- */

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const f = (n: number) => n.toFixed(2);

export function hexToRgb(hex: string): Rgb {
	return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
}

export function mixRgb(a: readonly number[], b: readonly number[], t: number): Rgb {
	return a.map((v, i) => lerp(v, b[i], t)) as Rgb;
}

export function rgbString(c: readonly number[]): string {
	return `rgb(${c.map((v) => Math.round(v)).join(',')})`;
}

/** 0 for neutral, else clamp((confidence - 0.4) / 0.45, 0, 1). */
export function confidenceWeight(label: string, confidence: number): number {
	if (label === 'neutral') return 0;
	return clamp((confidence - 0.4) / 0.45, 0, 1);
}

export type PersonaId = 'friendly' | 'calm' | 'sarcastic' | 'mentor' | 'silent_listener';
export type PersonaModifier = Partial<MoonParams> & Partial<DiscreteParams>;

/** Persona baselines, applied to BASE before the emotion blend (strong emotion still dominates). */
export const PERSONA_MODIFIERS: Record<PersonaId, PersonaModifier> = {
	friendly: {},
	calm: { bpm: 7, depth: 0.014, bob: 0.8, blink: [4, 8] },
	// One-sided raised brow and a dry mouth.
	sarcastic: { asym: 0.35, eyeOpen: 0.7, tilt: 2, mouthBase: -0.08 },
	mentor: { brow: 0.08, browOp: 0.45, gazeY: 0.1 },
	silent_listener: { bob: 0.5, bobHz: 0.1, bpm: 8, stars: 0.6, blink: [5, 9] }
};

export interface ComputeTargetsOptions {
	/** Character id; unknown or missing ids behave like `friendly`. */
	persona?: string;
	/** Guided breathing: slow, deep 4 s in / 6 s out with the guide ring. */
	breathing?: boolean;
	/** Quieter moon: no sparkles, half the bob, glow no brighter than BASE. */
	gentle?: boolean;
}

/** BASE with the persona's modifiers applied (BASE itself for unknown personas). */
export function personaBase(persona?: string): MoonParams & DiscreteParams {
	const mod: PersonaModifier =
		persona && Object.hasOwn(PERSONA_MODIFIERS, persona)
			? PERSONA_MODIFIERS[persona as PersonaId]
			: {};
	const { blink, blinkMs, sparkle, ...numeric } = mod;
	const base = {} as MoonParams;
	for (const k of NUMERIC_KEYS) base[k] = numeric[k] ?? BASE[k];
	return {
		...base,
		blink: blink ?? BASE.blink,
		blinkMs: blinkMs ?? BASE.blinkMs,
		sparkle: sparkle ?? BASE.sparkle
	};
}

export function computeTargets(
	activity: MoonActivity,
	label: string,
	confidence: number,
	options: ComputeTargetsOptions = {}
): MoonTargets {
	const resolved: EmotionLabel = isEmotionLabel(label) ? label : 'neutral';
	const e = EMOTIONS[resolved];
	const w = confidenceWeight(resolved, confidence);
	const base = personaBase(options.persona);

	const t = {} as MoonParams;
	for (const k of NUMERIC_KEYS) t[k] = lerp(base[k], e.p[k] ?? base[k], w);

	if (activity === 'listening') {
		t.eyeOpen = lerp(t.eyeOpen, 0.95, 0.6);
		t.eyeSmile *= 0.5;
		t.browOp = Math.max(t.browOp, 0.55);
		t.brow -= 1;
		t.gazeY = 0.55;
		t.gazeX *= 0.3;
		t.scale *= 1.03;
	} else if (activity === 'thinking') {
		t.eyeOpen = lerp(t.eyeOpen, 0.72, 0.5);
		t.eyeSmile *= 0.3;
		t.gazeX = 0.55;
		t.gazeY = -0.65;
		t.mouth *= 0.3;
		t.mouthW *= 0.75;
		t.browOp = Math.max(t.browOp, 0.45);
	} else if (activity === 'speaking') {
		t.eyeOpen = lerp(t.eyeOpen, 0.85, 0.4);
		t.eyeSmile *= 0.6;
		t.mouth *= 0.6;
	}

	const glowRgb = mixRgb(hexToRgb(BASE.glow), hexToRgb(e.glow ?? BASE.glow), w);
	const strong = w > 0.5;
	const discrete: DiscreteParams = {
		blink: strong ? (e.blink ?? base.blink) : base.blink,
		blinkMs: strong ? (e.blinkMs ?? base.blinkMs) : base.blinkMs,
		sparkle: strong ? (e.sparkle ?? 'none') : base.sparkle
	};

	if (options.breathing) {
		// 6 breaths/min = a 10 s cycle, split 4 s in / 6 s out by `breathCurve`.
		t.bpm = 6;
		t.guide = 1;
		t.depth = BASE.depth * 1.8;
		t.bob = 0;
	}
	if (options.gentle) {
		discrete.sparkle = 'none';
		t.bob *= 0.5;
		t.glowAmt = Math.min(t.glowAmt, BASE.glowAmt);
	}

	return {
		params: t,
		glowRgb,
		discrete,
		activityWeights: {
			listening: activity === 'listening' ? 1 : 0,
			thinking: activity === 'thinking' ? 1 : 0,
			speaking: activity === 'speaking' ? 1 : 0
		}
	};
}

/* ---------- geometry ---------- */

export function eyePath(cx: number, cy: number, o: number, s: number): string {
	const w = 4.6,
		h = 3.6 * o,
		lift = s * 2.6;
	const top = cy - 2 * h - 2 * lift * (1 - o * 0.6);
	const bot = cy + 2 * h - 2 * lift;
	return `M${f(cx - w)} ${f(cy)}Q${f(cx)} ${f(top)} ${f(cx + w)} ${f(cy)}Q${f(cx)} ${f(bot)} ${f(cx - w)} ${f(cy)}Z`;
}

export function browPath(outerX: number, innerX: number, outerY: number, innerY: number): string {
	const midX = (outerX + innerX) / 2,
		midY = (outerY + innerY) / 2 - 1.3;
	return `M${f(outerX)} ${f(outerY)}Q${f(midX)} ${f(midY)} ${f(innerX)} ${f(innerY)}`;
}

/** One closed shape whose lips part as `mo` rises. */
export function mouthPath(mx: number, my: number, mw: number, mouth: number, mo: number): string {
	const w = mw * (1 - mo * 0.15),
		c = mouth * 6.2,
		cy = my - mouth * 0.7;
	const up = my + c - mo * 1.6,
		lo = my + c + mo * 8.5;
	return `M${f(mx - w)} ${f(cy)}Q${f(mx)} ${f(up)} ${f(mx + w)} ${f(cy)}Q${f(mx)} ${f(lo)} ${f(mx - w)} ${f(cy)}Z`;
}

export const ease = (x: number): number => 0.5 - 0.5 * Math.cos(Math.PI * x);

/** Breathing: 40% inhale, 60% exhale, eased. `ph` in [0, 1). */
export const breathCurve = (ph: number): number =>
	ph < 0.4 ? ease(ph / 0.4) : 1 - ease((ph - 0.4) / 0.6);

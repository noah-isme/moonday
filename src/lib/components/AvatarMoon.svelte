<script lang="ts" module>
	import {
		ACTIVITIES,
		NUMERIC_KEYS,
		browPath,
		eyePath,
		hexToRgb,
		mixRgb,
		mouthPath,
		rgbString,
		type MoonActivity,
		type MoonParams,
		type MoonTargets
	} from '$lib/moon/expressions';

	const TAU = Math.PI * 2;
	const MOON_MID = hexToRgb('#fdecb8');
	const MOON_EDGE = hexToRgb('#d9a441');
	const ORBIT_OPACITY = [0.95, 0.6, 0.35] as const;

	const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
	const f = (n: number) => n.toFixed(2);

	/** Everything one frame needs; the live loop fills it from springs, still frames from targets. */
	interface FrameInput {
		p: MoonParams;
		glow: readonly number[];
		listening: number;
		thinking: number;
		/** Mouth opening, 0..1. */
		mo: number;
		/** Blink multiplier on eye opening, 1 = open. */
		blink: number;
		/** Breath curve value, 0..1 (0.5 = rest). */
		breath: number;
		bobY: number;
		gx: number;
		gy: number;
		ringPhases: readonly [number, number];
		orbitAngle: number;
	}

	interface MoonFrame {
		float: string;
		body: string;
		face: string;
		eyeL: string;
		eyeR: string;
		shines: { cx: string; cy: string; r: string; opacity: string }[];
		browL: string;
		browR: string;
		browOpacity: string;
		mouth: string;
		mouthOpacity: string;
		cheek: string;
		glowColor: string;
		glowStops: string[];
		glowR: string;
		moonMid: string;
		moonEdge: string;
		guideR: string;
		guideOpacity: string;
		rings: { r: string; opacity: string }[];
		orbit: { cx: string; cy: string; opacity: string }[];
	}

	/** Pure port of the prototype frame renderer (attribute values only, no DOM). */
	function buildFrame(i: FrameInput): MoonFrame {
		const p = i.p;
		const o = clamp(p.eyeOpen, 0, 1.05) * i.blink;
		const ex = i.gx * 2.1;
		const ey = i.gy * 1.6;
		const b = i.breath;
		const sx = p.scale * (1 + p.depth * (b - 0.5));
		const sy = p.scale * (1 + p.depth * (b - 0.5) * 2);

		const shine = clamp((o - 0.3) * 2, 0, 1) * 0.9;
		const sr = 1.05 * clamp(o * 1.6, 0, 1);
		const sh = 3.6 * o;

		const by = 38.6 + p.brow + ey * 0.5;
		const wy = p.worry;
		const as = p.asym;

		const ga = p.glowAmt;
		const glowColor = rgbString(i.glow);

		return {
			float: `translate(0 ${f(i.bobY)})`,
			body: `translate(50 50) rotate(${f(p.tilt * 0.3)}) scale(${f(sx)} ${f(sy)}) translate(-50 -50)`,
			face: `translate(${f(i.gx * 1.1)} ${f(i.gy * 0.9)}) rotate(${f(p.tilt)} 50 50)`,
			eyeL: eyePath(36 + ex, 47 + ey, o, p.eyeSmile),
			eyeR: eyePath(64 + ex, 47 + ey, o, p.eyeSmile),
			shines: [36, 64].map((cx) => ({
				cx: f(cx + ex + 1.3 + i.gx * 0.4),
				cy: f(47 + ey - sh * 0.45 - 0.2),
				r: f(sr),
				opacity: f(shine)
			})),
			browL: browPath(30.5 + ex, 41 + ex, by + wy * 1.4 - as * 3.8, by - wy * 3.2 - as * 3.8),
			browR: browPath(69.5 + ex, 59 + ex, by + wy * 1.4 + as * 0.8, by - wy * 3.2 + as * 0.8),
			browOpacity: f(clamp(p.browOp, 0, 1)),
			mouth: mouthPath(50 + ex * 0.6, 60 + ey * 0.4, p.mouthW, p.mouth, i.mo),
			mouthOpacity: f(clamp(i.mo * 5, 0, 1)),
			cheek: f(clamp(p.cheek, 0, 1) * 0.5),
			glowColor,
			glowStops: [ga, ga * 0.8, ga * 0.32, 0].map((op) => f(clamp(op, 0, 1))),
			glowR: f(78 * p.glowSize * (1 + (b - 0.5) * (0.06 + p.guide * 0.1))),
			moonMid: rgbString(mixRgb(MOON_MID, i.glow, 0.14 * ga)),
			moonEdge: rgbString(mixRgb(MOON_EDGE, i.glow, 0.32 * ga)),
			guideR: f(51 + b * 13),
			guideOpacity: f(p.guide * (0.22 + 0.38 * b)),
			rings: i.ringPhases.map((ph) => ({
				r: f(47 + ph * 17),
				opacity: f((1 - ph) * 0.55 * i.listening)
			})),
			orbit: ORBIT_OPACITY.map((op, k) => {
				const a = i.orbitAngle - k * 0.38;
				return {
					cx: f(50 + Math.cos(a) * 57),
					cy: f(50 + Math.sin(a) * 57 * 0.32 - 30),
					opacity: f(i.thinking * op)
				};
			})
		};
	}

	/** Snapped, motionless frame for static moons, reduced motion, SSR and paused live moons. */
	function stillFrame(t: MoonTargets, activity: MoonActivity): MoonFrame {
		return buildFrame({
			p: t.params,
			glow: t.glowRgb,
			listening: t.activityWeights.listening,
			thinking: t.activityWeights.thinking,
			mo: activity === 'speaking' ? 0.32 : clamp(t.params.mouthBase, 0, 1),
			blink: 1,
			breath: 0.5,
			bobY: 0,
			gx: t.params.gazeX,
			gy: t.params.gazeY,
			ringPhases: [0.35, 0.65],
			orbitAngle: -1.2
		});
	}
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { characterStore } from '$lib/stores/character.svelte';
	import {
		breathCurve,
		computeTargets,
		ease,
		type NumericKey,
		type Sparkle
	} from '$lib/moon/expressions';
	import { MoonSpring } from '$lib/moon/spring';
	import { emotionDisplay, isEmotionLabel, type EmotionLabel } from '$lib/emotion/palette';

	let {
		activity: activityProp,
		affect: affectProp,
		mode = 'live',
		detail = 'full',
		decorative,
		breathingHost = false,
		class: className = ''
	}: {
		/** Overrides `uiStore.activity` (live) or the `'idle'` default (static). */
		activity?: MoonActivity;
		/** Overrides `uiStore.affect` (live) or neutral (static). `label` is validated. */
		affect?: { label: string; confidence: number };
		/** `static` never animates and never reads `uiStore`. Fixed for the component's lifetime. */
		mode?: 'live' | 'static';
		detail?: 'full' | 'compact';
		/** Defaults to true for static moons. Decorative moons are hidden from assistive tech. */
		decorative?: boolean;
		/**
		 * The moon that leads a breathing session. While `uiStore.breathing` is active, only
		 * host moons animate; the host follows the session clock and always shows its guide ring.
		 */
		breathingHost?: boolean;
		class?: string;
	} = $props();

	const uid = $props.id();
	const isLive = untrack(() => mode) === 'live';

	const activity = $derived<MoonActivity>(activityProp ?? (isLive ? uiStore.activity : 'idle'));
	const label = $derived<EmotionLabel>(
		affectProp
			? isEmotionLabel(affectProp.label)
				? affectProp.label
				: 'neutral'
			: isLive
				? uiStore.affect.label
				: 'neutral'
	);
	const confidence = $derived(
		affectProp ? affectProp.confidence : isLive ? uiStore.affect.confidence : 0
	);
	const breathingLive = $derived(isLive && breathingHost && uiStore.breathing.active);
	// Live moons take the active conversation's persona (set by the chat page), falling back
	// to the selected companion. Static moons (bubbles, journal) stay persona-neutral.
	const targets = $derived(
		isLive
			? computeTargets(activity, label, confidence, {
					persona: uiStore.personaId ?? characterStore.activeCharacter.id,
					breathing: breathingLive,
					gentle: uiStore.gentle
				})
			: computeTargets(activity, label, confidence)
	);
	const compact = $derived(detail === 'compact');
	const isDecorative = $derived(decorative ?? !isLive);
	const title = $derived(
		`MOONDAY moon, ${ACTIVITIES[activity].label.toLowerCase()}` +
			(label !== 'neutral' ? `, responding to ${emotionDisplay(label).toLowerCase()}` : '')
	);

	// Live moons render their first frame from markup (SSR-safe) and are then driven
	// imperatively, so the markup values must not react. Static moons re-render reactively.
	const initialFrame = untrack(() => stillFrame(targets, activity));
	const frame = $derived(isLive ? initialFrame : stillFrame(targets, activity));

	let root: HTMLDivElement | undefined;
	let inView = $state(false);
	let pageVisible = $state(true);
	const running = $derived(
		isLive &&
			inView &&
			pageVisible &&
			!prefersReducedMotion.current &&
			(!uiStore.breathing.active || breathingHost)
	);

	/* ---------- live engine (never created for static moons) ---------- */

	type Engine = {
		params: Record<NumericKey, MoonSpring>;
		glow: MoonSpring[];
		listening: MoonSpring;
		thinking: MoonSpring;
		speaking: MoonSpring;
		mouth: MoonSpring;
		sacX: MoonSpring;
		sacY: MoonSpring;
		all: MoonSpring[];
	};

	function createEngine(t: MoonTargets): Engine {
		const params = {} as Record<NumericKey, MoonSpring>;
		for (const k of NUMERIC_KEYS) params[k] = new MoonSpring(t.params[k]);
		const glow = t.glowRgb.map((c) => new MoonSpring(c, 0.04, 0.82));
		const w = t.activityWeights;
		const listening = new MoonSpring(w.listening, 0.08, 0.75);
		const thinking = new MoonSpring(w.thinking, 0.08, 0.75);
		const speaking = new MoonSpring(w.speaking, 0.1, 0.7);
		const mouth = new MoonSpring(clamp(t.params.mouthBase, 0, 1), 0.42, 0.52);
		const sacX = new MoonSpring(0, 0.22, 0.6);
		const sacY = new MoonSpring(0, 0.22, 0.6);
		return {
			params,
			glow,
			listening,
			thinking,
			speaking,
			mouth,
			sacX,
			sacY,
			all: [...Object.values(params), ...glow, listening, thinking, speaking, mouth, sacX, sacY]
		};
	}

	function retarget(e: Engine, t: MoonTargets) {
		for (const k of NUMERIC_KEYS) e.params[k].target = t.params[k];
		e.glow.forEach((s, i) => (s.target = t.glowRgb[i]));
		e.listening.target = t.activityWeights.listening;
		e.thinking.target = t.activityWeights.thinking;
		e.speaking.target = t.activityWeights.speaking;
	}

	const engine = isLive ? untrack(() => createEngine(targets)) : null;

	// Non-reactive loop state shared by the effects below.
	let liveActivity: MoonActivity = untrack(() => activity);
	let discrete = untrack(() => targets.discrete);
	let prevLabel: EmotionLabel = untrack(() => label);
	let blinkQueued = false;

	/* ---------- element refs ---------- */

	// $state so refs inside {#if} blocks stay in sync (elements themselves are not proxied).
	const el = $state<{
		float?: SVGGElement;
		body?: SVGGElement;
		face?: SVGGElement;
		eyeL?: SVGPathElement;
		eyeR?: SVGPathElement;
		shineL?: SVGCircleElement;
		shineR?: SVGCircleElement;
		browL?: SVGPathElement;
		browR?: SVGPathElement;
		mouth?: SVGPathElement;
		cheekL?: SVGEllipseElement;
		cheekR?: SVGEllipseElement;
		glow?: SVGCircleElement;
		g0?: SVGStopElement;
		g1?: SVGStopElement;
		g2?: SVGStopElement;
		g3?: SVGStopElement;
		m1?: SVGStopElement;
		m2?: SVGStopElement;
		guide?: SVGCircleElement;
		ring0?: SVGCircleElement;
		ring1?: SVGCircleElement;
		orbit0?: SVGCircleElement;
		orbit1?: SVGCircleElement;
		orbit2?: SVGCircleElement;
		sparks?: SVGGElement;
	}>({});

	function set(node: Element | undefined, name: string, value: string) {
		node?.setAttribute(name, value);
	}

	function applyFrame(fr: MoonFrame) {
		set(el.float, 'transform', fr.float);
		set(el.body, 'transform', fr.body);
		set(el.face, 'transform', fr.face);
		set(el.eyeL, 'd', fr.eyeL);
		set(el.eyeR, 'd', fr.eyeR);
		[el.shineL, el.shineR].forEach((node, i) => {
			const s = fr.shines[i];
			set(node, 'cx', s.cx);
			set(node, 'cy', s.cy);
			set(node, 'r', s.r);
			set(node, 'opacity', s.opacity);
		});
		set(el.browL, 'd', fr.browL);
		set(el.browR, 'd', fr.browR);
		set(el.browL, 'opacity', fr.browOpacity);
		set(el.browR, 'opacity', fr.browOpacity);
		set(el.mouth, 'd', fr.mouth);
		set(el.mouth, 'fill-opacity', fr.mouthOpacity);
		set(el.cheekL, 'opacity', fr.cheek);
		set(el.cheekR, 'opacity', fr.cheek);
		[el.g0, el.g1, el.g2, el.g3].forEach((stop, i) => {
			set(stop, 'stop-color', fr.glowColor);
			set(stop, 'stop-opacity', fr.glowStops[i]);
		});
		set(el.glow, 'r', fr.glowR);
		set(el.m1, 'stop-color', fr.moonMid);
		set(el.m2, 'stop-color', fr.moonEdge);
		set(el.guide, 'r', fr.guideR);
		set(el.guide, 'stroke', fr.glowColor);
		set(el.guide, 'opacity', fr.guideOpacity);
		[el.ring0, el.ring1].forEach((ring, i) => {
			set(ring, 'r', fr.rings[i].r);
			set(ring, 'opacity', fr.rings[i].opacity);
		});
		[el.orbit0, el.orbit1, el.orbit2].forEach((dot, i) => {
			set(dot, 'cx', fr.orbit[i].cx);
			set(dot, 'cy', fr.orbit[i].cy);
			set(dot, 'opacity', fr.orbit[i].opacity);
		});
	}

	/* ---------- sparks (full detail, running only) ---------- */

	type Spark = {
		x: number;
		y: number;
		vx: number;
		vy: number;
		life: number;
		age: number;
		o: number;
		node: SVGCircleElement;
	};
	const sparks: Spark[] = [];
	const SPARK_GAP: Partial<Record<Sparkle, number>> = { twinkle: 240, rise: 380, drift: 850 };
	const rand = (a: number, b: number) => a + Math.random() * (b - a);

	function spawnSpark(type: Sparkle) {
		if (!el.sparks) return;
		let s: Omit<Spark, 'node' | 'age'> & { r: number; c: string };
		if (type === 'twinkle') {
			const a = rand(0, TAU);
			const r = rand(52, 68);
			s = {
				x: 50 + Math.cos(a) * r,
				y: 50 + Math.sin(a) * r,
				vx: 0,
				vy: -0.004,
				life: rand(1100, 1900),
				r: rand(0.9, 1.8),
				c: '#fff4cf',
				o: 0.95
			};
		} else if (type === 'rise') {
			s = {
				x: rand(18, 82),
				y: rand(96, 108),
				vx: rand(-0.002, 0.002),
				vy: -rand(0.018, 0.028),
				life: rand(3200, 4200),
				r: rand(0.8, 1.5),
				c: '#ffd9c4',
				o: 0.85
			};
		} else {
			const left = Math.random() < 0.5;
			s = {
				x: left ? -18 : 118,
				y: rand(8, 92),
				vx: left ? rand(0.006, 0.01) : -rand(0.006, 0.01),
				vy: 0,
				life: rand(4500, 6000),
				r: rand(0.7, 1.2),
				c: '#c9f3ea',
				o: 0.45
			};
		}
		const node = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
		node.setAttribute('r', f(s.r));
		node.setAttribute('fill', s.c);
		node.setAttribute('opacity', '0');
		el.sparks.appendChild(node);
		sparks.push({ x: s.x, y: s.y, vx: s.vx, vy: s.vy, life: s.life, o: s.o, age: 0, node });
	}

	function clearSparks() {
		for (const s of sparks) s.node.remove();
		sparks.length = 0;
	}

	/* ---------- frame loop ---------- */

	function startLoop(e: Engine): () => void {
		let raf = 0;
		let last = performance.now();
		let breathPh = 0;
		let bobPh = 0;
		let nextSaccade = last + 1500;
		let nextBlink = last + 2000;
		let blinkStart = -1;
		let nextSyl = 0;
		let sylEnv = 0;
		let nextSpark = 0;
		const p = {} as MoonParams;

		function blinkFactor(now: number): number {
			if (blinkStart < 0 && (now >= nextBlink || blinkQueued)) {
				blinkStart = now;
				blinkQueued = false;
			}
			if (blinkStart < 0) return 1;
			const t = (now - blinkStart) / discrete.blinkMs;
			if (t >= 1) {
				blinkStart = -1;
				nextBlink =
					now + (Math.random() < 0.14 ? 220 : rand(discrete.blink[0], discrete.blink[1]) * 1000);
				return 1;
			}
			return t < 0.45 ? 1 - ease(t / 0.45) : ease((t - 0.45) / 0.55);
		}

		function mouthLevel(now: number, n: number): number {
			const wall = Date.now();
			sylEnv *= Math.pow(0.86, n);
			if (wall - uiStore.mouth.lastPulseAt < 500) return uiStore.mouth.sample(wall);
			const audio = uiStore.audioLevel?.sample();
			if (audio != null) return audio;
			if (liveActivity === 'speaking' && now > nextSyl) {
				sylEnv = Math.max(sylEnv, rand(0.3, 0.85));
				nextSyl = now + rand(110, 260);
			}
			return sylEnv;
		}

		function updateSparks(now: number, dt: number) {
			const gap = SPARK_GAP[discrete.sparkle];
			if (gap && now > nextSpark && sparks.length < 14) {
				spawnSpark(discrete.sparkle);
				nextSpark = now + gap * rand(0.7, 1.3);
			}
			for (let i = sparks.length - 1; i >= 0; i--) {
				const s = sparks[i];
				s.age += dt;
				s.x += s.vx * dt;
				s.y += s.vy * dt;
				const k = s.age / s.life;
				if (k >= 1) {
					s.node.remove();
					sparks.splice(i, 1);
					continue;
				}
				s.node.setAttribute('cx', f(s.x));
				s.node.setAttribute('cy', f(s.y));
				s.node.setAttribute('opacity', f(Math.sin(Math.PI * k) * s.o));
			}
		}

		function tick(now: number) {
			const dt = Math.min(64, Math.max(0, now - last));
			last = now;
			const n = dt / 16.667;
			for (const s of e.all) s.step(n);
			for (const k of NUMERIC_KEYS) p[k] = e.params[k].value;

			// A session host follows the wall clock so the ring matches the overlay's countdown
			// (same arithmetic as `breathPhase` in `$lib/breathing/session`).
			const session = breathingHost ? uiStore.breathing : null;
			breathPh = session?.active
				? (Math.max(0, Date.now() - session.startedAt) % 10_000) / 10_000
				: (breathPh + (dt / 1000) * (p.bpm / 60)) % 1;
			bobPh = (bobPh + (dt / 1000) * p.bobHz) % 1;

			if (now > nextSaccade) {
				const big = e.thinking.value > 0.5 ? 0.35 : 0.14;
				e.sacX.target = rand(-big, big);
				e.sacY.target = rand(-big * 0.6, big * 0.6);
				nextSaccade = now + rand(1400, 4200);
			}
			const think = e.thinking.value;

			e.mouth.target = clamp(p.mouthBase + mouthLevel(now, n) * e.speaking.value, 0, 1);

			applyFrame(
				buildFrame({
					p,
					glow: e.glow.map((s) => s.value),
					listening: e.listening.value,
					thinking: think,
					mo: e.mouth.value,
					blink: blinkFactor(now),
					breath: breathCurve(breathPh),
					bobY: Math.sin(bobPh * TAU) * p.bob,
					gx: p.gazeX + e.sacX.value + Math.sin(now / 900) * 0.14 * think,
					gy: p.gazeY + e.sacY.value + Math.cos(now / 1300) * 0.1 * think,
					ringPhases: [(now / 1700) % 1, (now / 1700 + 0.5) % 1],
					orbitAngle: now / 650
				})
			);
			if (!compact) updateSparks(now, dt);
			raf = requestAnimationFrame(tick);
		}

		raf = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(raf);
	}

	/** Snap every spring to its target and paint one motionless frame. */
	function renderStill(e: Engine, t: MoonTargets, a: MoonActivity) {
		e.sacX.target = 0;
		e.sacY.target = 0;
		e.mouth.target = a === 'speaking' ? 0.32 : clamp(t.params.mouthBase, 0, 1);
		for (const s of e.all) s.snap();
		applyFrame(stillFrame(t, a));
	}

	// Retarget springs whenever activity or affect changes. Never writes to the store.
	$effect(() => {
		if (!engine) return;
		const t = targets;
		const a = activity;
		const l = label;
		untrack(() => {
			retarget(engine, t);
			discrete = t.discrete;
			liveActivity = a;
			if (l !== prevLabel) {
				prevLabel = l;
				blinkQueued = true;
			}
			if (!running) renderStill(engine, t, a);
		});
	});

	// One rAF loop, only while live, on screen, the tab is visible and motion is allowed.
	$effect(() => {
		if (!engine) return;
		if (!running) {
			untrack(() => renderStill(engine, targets, activity));
			return;
		}
		const stop = startLoop(engine);
		return () => {
			stop();
			clearSparks();
		};
	});

	// Visibility inputs for live moons.
	$effect(() => {
		if (!isLive || !root) return;
		const node = root;
		const onVisibility = () => (pageVisible = !document.hidden);
		onVisibility();
		document.addEventListener('visibilitychange', onVisibility);

		let observer: IntersectionObserver | undefined;
		if (typeof IntersectionObserver === 'undefined') {
			inView = true;
		} else {
			observer = new IntersectionObserver((entries) => {
				for (const entry of entries) inView = entry.isIntersecting;
			});
			observer.observe(node);
		}

		return () => {
			document.removeEventListener('visibilitychange', onVisibility);
			observer?.disconnect();
		};
	});
</script>

<div
	bind:this={root}
	class="relative block aspect-square h-full w-full select-none {className}"
	data-moon-running={running ? 'true' : 'false'}
>
	<svg
		viewBox={compact ? '-8 -8 116 116' : '-30 -30 160 160'}
		class="block h-full w-full overflow-visible"
		role={isDecorative ? undefined : 'img'}
		aria-hidden={isDecorative ? 'true' : undefined}
		aria-labelledby={isDecorative ? undefined : `${uid}-title`}
	>
		{#if !isDecorative}
			<title id="{uid}-title">{title}</title>
		{/if}
		<defs>
			<radialGradient id="{uid}-glow" cx="50%" cy="50%" r="50%">
				<stop
					bind:this={el.g0}
					offset="0"
					stop-color={frame.glowColor}
					stop-opacity={frame.glowStops[0]}
				/>
				<stop
					bind:this={el.g1}
					offset=".56"
					stop-color={frame.glowColor}
					stop-opacity={frame.glowStops[1]}
				/>
				<stop
					bind:this={el.g2}
					offset=".76"
					stop-color={frame.glowColor}
					stop-opacity={frame.glowStops[2]}
				/>
				<stop
					bind:this={el.g3}
					offset="1"
					stop-color={frame.glowColor}
					stop-opacity={frame.glowStops[3]}
				/>
			</radialGradient>
			<radialGradient id="{uid}-moon" cx="50%" cy="50%" r="50%" fx="32%" fy="30%">
				<stop offset="0" stop-color="#fffdf5" />
				<stop bind:this={el.m1} offset=".7" stop-color={frame.moonMid} />
				<stop bind:this={el.m2} offset="1" stop-color={frame.moonEdge} />
			</radialGradient>
			<radialGradient id="{uid}-shade" cx="74%" cy="30%" r="44%">
				<stop offset="0" stop-color="#000" stop-opacity="0" />
				<stop offset="1" stop-color="#000" stop-opacity=".42" />
			</radialGradient>
		</defs>

		<g bind:this={el.float} transform={frame.float}>
			<circle
				bind:this={el.glow}
				class="moon-glow"
				cx="50"
				cy="50"
				r={frame.glowR}
				fill="url(#{uid}-glow)"
			/>
			{#if !compact || breathingHost}
				<circle
					bind:this={el.guide}
					cx="50"
					cy="50"
					r={frame.guideR}
					fill="none"
					stroke={frame.glowColor}
					stroke-width=".9"
					opacity={frame.guideOpacity}
				/>
			{/if}
			<g fill="none" stroke="#5fd3e8" stroke-width=".7">
				<circle
					bind:this={el.ring0}
					cx="50"
					cy="50"
					r={frame.rings[0].r}
					opacity={frame.rings[0].opacity}
				/>
				<circle
					bind:this={el.ring1}
					cx="50"
					cy="50"
					r={frame.rings[1].r}
					opacity={frame.rings[1].opacity}
				/>
			</g>
			{#if !compact}
				<g bind:this={el.sparks}></g>
				<g fill="#c9bdf5">
					<circle
						bind:this={el.orbit0}
						r="2.2"
						cx={frame.orbit[0].cx}
						cy={frame.orbit[0].cy}
						opacity={frame.orbit[0].opacity}
					/>
					<circle
						bind:this={el.orbit1}
						r="1.7"
						cx={frame.orbit[1].cx}
						cy={frame.orbit[1].cy}
						opacity={frame.orbit[1].opacity}
					/>
					<circle
						bind:this={el.orbit2}
						r="1.2"
						cx={frame.orbit[2].cx}
						cy={frame.orbit[2].cy}
						opacity={frame.orbit[2].opacity}
					/>
				</g>
			{/if}
			<g bind:this={el.body} transform={frame.body}>
				<circle cx="50" cy="50" r="45" fill="url(#{uid}-moon)" />
				{#if !compact}
					<g fill="#56677a" opacity=".13">
						<circle cx="29" cy="31" r="5" />
						<circle cx="72" cy="36" r="6.5" />
						<circle cx="38" cy="76" r="5.5" />
						<circle cx="66" cy="73" r="3.5" />
						<circle cx="20" cy="62" r="2.5" />
					</g>
				{/if}
				<circle class="moon-edge" cx="50" cy="50" r="45" fill="url(#{uid}-shade)" />
				<g
					bind:this={el.face}
					transform={frame.face}
					fill="none"
					stroke="#14212e"
					stroke-linecap="round"
					stroke-linejoin="round"
				>
					{#if !compact}
						<ellipse
							bind:this={el.cheekL}
							cx="25"
							cy="55"
							rx="4.4"
							ry="2.5"
							fill="#f28b9b"
							stroke="none"
							opacity={frame.cheek}
						/>
						<ellipse
							bind:this={el.cheekR}
							cx="75"
							cy="55"
							rx="4.4"
							ry="2.5"
							fill="#f28b9b"
							stroke="none"
							opacity={frame.cheek}
						/>
					{/if}
					<path bind:this={el.eyeL} d={frame.eyeL} fill="#14212e" stroke-width="2.1" />
					<path bind:this={el.eyeR} d={frame.eyeR} fill="#14212e" stroke-width="2.1" />
					<circle
						bind:this={el.shineL}
						cx={frame.shines[0].cx}
						cy={frame.shines[0].cy}
						r={frame.shines[0].r}
						opacity={frame.shines[0].opacity}
						fill="#fff"
						stroke="none"
					/>
					<circle
						bind:this={el.shineR}
						cx={frame.shines[1].cx}
						cy={frame.shines[1].cy}
						r={frame.shines[1].r}
						opacity={frame.shines[1].opacity}
						fill="#fff"
						stroke="none"
					/>
					<path
						bind:this={el.browL}
						d={frame.browL}
						opacity={frame.browOpacity}
						stroke-width="1.7"
					/>
					<path
						bind:this={el.browR}
						d={frame.browR}
						opacity={frame.browOpacity}
						stroke-width="1.7"
					/>
					<path
						bind:this={el.mouth}
						d={frame.mouth}
						fill="#14212e"
						fill-opacity={frame.mouthOpacity}
						stroke-width="2.1"
					/>
				</g>
			</g>
		</g>
	</svg>
</div>

<style>
	/* Light theme: the additive glow washes out on a pale page, so multiply it and
	   give the disc a faint edge so the moon keeps its silhouette. */
	:global(html[data-theme='light']) .moon-glow {
		mix-blend-mode: multiply;
		opacity: 0.55;
	}

	:global(html[data-theme='light']) .moon-edge {
		stroke: color-mix(in srgb, var(--color-soft-white) 25%, transparent);
		stroke-width: 0.8;
	}
</style>

<script lang="ts">
	import { moodStore } from '$lib/stores/mood.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { buildTrendSeries, type TrendRange } from '$lib/journal/trends';
	import { onMount } from 'svelte';
	import { ArrowDown, ArrowRight, ArrowUp, Lightbulb } from 'lucide-svelte';
	import { emotionHex, emotionDisplay, isEmotionLabel } from '$lib/emotion/palette';
	import AvatarMoonStatic from '$lib/components/AvatarMoonStatic.svelte';

	const POSITIVE_HEX = emotionHex('happy');
	const NEUTRAL_HEX = emotionHex('neutral');
	const NEGATIVE_HEX = emotionHex('sad');

	interface TrendData {
		date: string;
		moodScore: number;
		label?: string;
		moodLabel?: string;
		createdAt?: string;
	}
	interface ReflectionData {
		id: string;
		date: string;
		moodSummary?: string;
		emotionalSummary?: string;
		importantEvents?: string;
		suggestedFocus?: string;
	}
	interface WeeklyReflectionData {
		id?: string;
		weekStart?: string;
		summary?: string;
		insights?: string[];
		suggestions?: string[];
		reflection?: string;
		status?: string;
		whatHelped?: string;
		whatFeltHeavy?: string;
		suggestedFocus?: string;
		correction?: string;
	}
	interface EmotionSummaryData {
		weekStart: string;
		sampleSize: { moods: number; messages: number };
		averageMood: number | null;
		previousAverageMood: number | null;
		delta: number | null;
		dailyAverages: { date: string; average: number | null }[];
		topEmotions: { label: string; count: number; share: number }[];
		notableShifts: { date: string; from: number; to: number; change: number }[];
		narrative: string;
	}

	let trendsData = $state<TrendData[]>([]);
	let reflections = $state<ReflectionData[]>([]);
	let weekly = $state<WeeklyReflectionData | null>(null);
	let weeklyDraft = $state<WeeklyReflectionData | null>(null);
	let weekStart = $state('');
	let weeklyLoading = $state(false);
	let correction = $state('');
	let showCorrection = $state(false);
	let trendRange = $state<TrendRange>('week');
	let emotionSummary = $state<EmotionSummaryData | null>(null);
	let deeperNarrative = $state<{ text: string; source: 'ai' | 'deterministic' } | null>(null);
	let narrativeLoading = $state(false);

	const trendRanges: Array<{ value: TrendRange; label: string }> = [
		{ value: 'day', label: 'Day' },
		{ value: 'week', label: 'Week' },
		{ value: 'month', label: 'Month' }
	];

	onMount(async () => {
		try {
			const [trendsResponse, reflectionsResponse, weeklyResponse] = await Promise.all([
				fetch('/api/journal/trends'),
				fetch('/api/reflections'),
				fetch('/api/journal/weekly')
			]);
			if (trendsResponse.ok) trendsData = await trendsResponse.json();
			if (reflectionsResponse.ok) reflections = await reflectionsResponse.json();
			if (weeklyResponse.ok) {
				const data = await weeklyResponse.json();
				weekly = data.reflection;
				weeklyDraft = data.draft;
				weekStart = data.weekStart;
				emotionSummary = data.emotionSummary ?? null;
			}

			// A non-ok response left the page looking simply empty, which reads as
			// "you have no entries" rather than "this did not load".
			if (!trendsResponse.ok || !reflectionsResponse.ok || !weeklyResponse.ok) {
				uiStore.setNotice('Part of your journal could not be loaded.', 'error');
			}
		} catch (e) {
			console.error('Failed to fetch journal:', e);
			uiStore.setNotice('Could not reach the server. Your journal may be incomplete.', 'error');
		}
	});

	async function generateWeeklyReflection() {
		weeklyLoading = true;
		try {
			const response = await fetch('/api/journal/weekly', { method: 'POST' });
			if (!response.ok) throw new Error('Unable to create weekly reflection.');
			weekly = (await response.json()).reflection;
			showCorrection = false;
			correction = '';
		} catch (error) {
			console.error(error);
			// Without this the button just reverts from "Generating…" and nothing
			// appears, which is indistinguishable from the click not registering.
			uiStore.setNotice('Could not create the weekly reflection. Please try again.', 'error');
		} finally {
			weeklyLoading = false;
		}
	}

	async function reflectDeeper() {
		narrativeLoading = true;
		try {
			const response = await fetch('/api/journal/weekly/narrative', { method: 'POST' });
			if (response.status === 429) {
				uiStore.setNotice('That was a few requests in a row. Try again in a minute.', 'error');
				return;
			}
			if (!response.ok) throw new Error('Unable to reflect on this week.');
			const data = await response.json();
			deeperNarrative = { text: data.narrative, source: data.source };
		} catch (error) {
			console.error(error);
			uiStore.setNotice('Could not reflect on this week right now. Please try again.', 'error');
		} finally {
			narrativeLoading = false;
		}
	}

	function emotionName(label: string) {
		return isEmotionLabel(label)
			? emotionDisplay(label)
			: label.charAt(0).toUpperCase() + label.slice(1);
	}

	let moodTrend = $derived.by(() => {
		const delta = emotionSummary?.delta;
		if (delta === null || delta === undefined) return null;
		if (Math.abs(delta) < 0.5) return { icon: ArrowRight, text: 'about the same as last week' };
		return delta > 0
			? { icon: ArrowUp, text: 'a little lighter than last week' }
			: { icon: ArrowDown, text: 'a little heavier than last week' };
	});

	async function giveWeeklyFeedback(action: 'dismiss' | 'correct') {
		if (!weekly || (action === 'correct' && !correction.trim())) return;
		const response = await fetch('/api/journal/weekly', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id: weekly.id, action, correction: correction.trim() || undefined })
		});
		if (response.ok) {
			weekly = (await response.json()).reflection;
		} else {
			uiStore.setNotice('Could not save that response. Please try again.', 'error');
		}
	}

	function formatDate(value: string) {
		return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
			weekday: 'long',
			month: 'short',
			day: 'numeric'
		});
	}

	let trendSource = $derived(trendsData.length > 0 ? trendsData : moodStore.logs);
	let trendSeries = $derived.by(() => buildTrendSeries(trendSource, trendRange));
	let trendDescription = $derived.by(() => {
		if (trendRange === 'day') {
			return `${trendSeries.length} individual check-in${trendSeries.length === 1 ? '' : 's'} today`;
		}
		if (trendRange === 'week') {
			return `${trendSeries.length} logged day${trendSeries.length === 1 ? '' : 's'} this week · daily average`;
		}
		return `${trendSeries.length} logged week${trendSeries.length === 1 ? '' : 's'} this month · weekly average`;
	});

	// SVG Chart sizing parameters
	const width = 500;
	const height = 150;
	const padding = 25;

	// Scale points helper
	let chartPoints = $derived.by(() => {
		if (trendSeries.length === 0) return [];

		const xStep = (width - padding * 2) / Math.max(1, trendSeries.length - 1);

		return trendSeries.map((point, index) => {
			const x = trendSeries.length === 1 ? width / 2 : padding + index * xStep;
			// Map moodScore (-5 to 5) to Y height: -5 is bottom (height - padding), 5 is top (padding)
			const normalizedScore = (point.score + 5) / 10; // 0 to 1
			const y = height - padding - normalizedScore * (height - padding * 2);

			return {
				x,
				y,
				timestamp: point.timestamp,
				score: point.score,
				label: point.moodLabel,
				axisLabel: point.label,
				count: point.count
			};
		});
	});

	// One still moon per logged bucket (max 31), tinted by the bucket's dominant feeling.
	let moonPoints = $derived(
		chartPoints
			.filter((pt) => pt.count > 0)
			.slice(-31)
			.map((pt) => {
				const label = isEmotionLabel(pt.label) ? pt.label : 'neutral';
				return { ...pt, emotion: label, display: emotionDisplay(label), hex: emotionHex(label) };
			})
	);

	function formatScore(score: number) {
		const rounded = Number.isInteger(score) ? String(score) : score.toFixed(1);
		return score > 0 ? `+${rounded}` : rounded;
	}

	// SVG Path command generator
	let linePath = $derived.by(() => {
		if (chartPoints.length < 2) return '';
		return chartPoints.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
	});
</script>

<div class="space-y-8 select-none">
	<!-- Page Header -->
	<div class="space-y-2 select-none">
		<p class="eyebrow">Journal</p>
		<h1 class="font-display text-2xl font-extrabold tracking-tight text-soft-white md:text-3xl">
			Your inner weather, over time
		</h1>
		<p class="text-sm text-slate-gray">
			See how your moods have moved, and read the gentle focus points MOONDAY noticed along the way.
		</p>
	</div>

	<div class="bg-soft-dark-blue border border-violet-glow/20 rounded-3xl p-5 md:p-6 shadow-xl">
		<div class="flex flex-wrap items-start justify-between gap-3">
			<div>
				<h2 class="text-sm font-bold text-soft-white">This week, tentatively</h2>
				<p class="mt-1 text-sm text-slate-gray">
					Built from your logged moods, daily reflections, and memories you approved. This is a
					reflection, not a diagnosis.
				</p>
			</div>
			<button
				type="button"
				onclick={generateWeeklyReflection}
				disabled={weeklyLoading}
				class="min-h-11 rounded-xl bg-violet-glow px-4 text-sm font-semibold text-deep-navy disabled:opacity-50 md:min-h-9"
				>{weeklyLoading
					? 'Generating…'
					: weekly
						? 'Refresh reflection'
						: 'Generate weekly reflection'}</button
			>
		</div>
		{#if weekly && weekly.status !== 'dismissed'}
			<div class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
				<div class="rounded-2xl bg-deep-navy/45 p-3 sm:col-span-2">
					<p class="font-semibold text-pale-silver">{weekly.summary}</p>
				</div>
				<div class="rounded-2xl border border-slate-gray/10 p-3">
					<p class="text-xs font-bold uppercase tracking-wide text-cyan-glow">
						What may have helped
					</p>
					<p class="mt-1.5 text-pale-silver">{weekly.whatHelped}</p>
				</div>
				<div class="rounded-2xl border border-slate-gray/10 p-3">
					<p class="text-xs font-bold uppercase tracking-wide text-moon-yellow">
						What may have felt heavy
					</p>
					<p class="mt-1.5 text-pale-silver">{weekly.whatFeltHeavy}</p>
				</div>
				<div class="rounded-2xl border border-violet-glow/20 bg-violet-glow/5 p-3 sm:col-span-2">
					<p class="text-xs font-bold uppercase tracking-wide text-violet-glow">Suggested focus</p>
					<p class="mt-1.5 text-pale-silver">{weekly.suggestedFocus}</p>
				</div>
			</div>
			{#if weekly.correction}<p class="mt-3 text-sm text-cyan-glow">
					Your correction: {weekly.correction}
				</p>{/if}
			<div class="mt-3 flex flex-wrap items-center gap-2 text-sm">
				<button
					type="button"
					onclick={() => (showCorrection = !showCorrection)}
					class="min-h-11 rounded-lg border border-slate-gray/15 px-3 text-slate-gray hover:text-pale-silver md:min-h-9"
					>Correct this</button
				>
				<button
					type="button"
					onclick={() => giveWeeklyFeedback('dismiss')}
					class="min-h-11 rounded-lg px-3 text-slate-gray hover:text-soft-red md:min-h-9"
					>Dismiss insight</button
				>
				<span class="ml-auto text-xs text-slate-gray">Week of {formatDate(weekStart)}</span>
			</div>
			{#if showCorrection}
				<div class="mt-3 flex gap-2">
					<input
						bind:value={correction}
						maxlength="1000"
						placeholder="What should MOONDAY understand differently?"
						aria-label="Your correction"
						class="min-w-0 flex-1 rounded-xl border border-slate-gray/15 bg-deep-navy px-3 py-2 text-sm text-soft-white"
					/><button
						type="button"
						onclick={() => giveWeeklyFeedback('correct')}
						class="min-h-11 rounded-xl bg-cyan-glow px-3 text-sm font-semibold text-deep-navy md:min-h-9"
						>Save correction</button
					>
				</div>
			{/if}
		{:else if weekly?.status === 'dismissed'}
			<p class="mt-4 text-sm text-slate-gray">
				You dismissed this week’s reflection. You can generate a new one whenever it would be
				useful.
			</p>
		{:else if weeklyDraft}
			<p class="mt-4 text-sm text-slate-gray">{weeklyDraft.summary}</p>
		{:else}
			<p class="mt-4 text-sm text-slate-gray">
				No weekly reflection yet. A few check-ins or conversations give MOONDAY something to reflect
				on.
			</p>
		{/if}

		{#if emotionSummary}
			<section
				aria-labelledby="emotional-weather-heading"
				aria-busy={narrativeLoading}
				class="mt-5 rounded-2xl border border-slate-gray/10 bg-deep-navy/45 p-4"
			>
				<div class="flex flex-wrap items-start justify-between gap-3">
					<h3 id="emotional-weather-heading" class="text-sm font-bold text-soft-white">
						Emotional weather this week
					</h3>
					{#if emotionSummary.averageMood !== null}
						<p class="flex items-center gap-1.5 text-sm text-pale-silver">
							<span
								>Average mood <span class="tabular-nums font-semibold"
									>{formatScore(emotionSummary.averageMood)}</span
								></span
							>
							{#if moodTrend}
								{@const TrendIcon = moodTrend.icon}
								<span class="flex items-center gap-1 text-slate-gray">
									<span aria-hidden="true">·</span>
									<TrendIcon size={14} aria-hidden="true" />
									{moodTrend.text}
								</span>
							{/if}
						</p>
					{/if}
				</div>

				{#if emotionSummary.topEmotions.length > 0}
					<ul aria-label="Most frequent feelings" class="mt-3 flex flex-wrap gap-2">
						{#each emotionSummary.topEmotions as emotion (emotion.label)}
							<li
								class="flex items-center gap-1.5 rounded-full border border-slate-gray/15 px-2.5 py-1 text-xs font-semibold text-pale-silver"
							>
								{#if isEmotionLabel(emotion.label)}
									<span
										class="h-2 w-2 rounded-full"
										style:background-color={emotionHex(emotion.label)}
										aria-hidden="true"
									></span>
								{/if}
								{emotionName(emotion.label)}
								<span class="text-slate-gray tabular-nums">{Math.round(emotion.share * 100)}%</span>
							</li>
						{/each}
					</ul>
				{/if}

				{#if emotionSummary.notableShifts.length > 0}
					<ul aria-label="Noticeable shifts" class="mt-3 space-y-1 text-sm text-slate-gray">
						{#each emotionSummary.notableShifts as shift (shift.date)}
							<li>
								Around {formatDate(shift.date)}: {formatScore(shift.from)} to {formatScore(
									shift.to
								)},
								{shift.change > 0 ? 'lighter' : 'heavier'} than the day before
							</li>
						{/each}
					</ul>
				{/if}

				<p class="mt-3 text-sm leading-relaxed text-pale-silver" aria-live="polite">
					{deeperNarrative?.text ?? emotionSummary.narrative}
				</p>
				{#if deeperNarrative}
					<p class="mt-1 text-xs text-slate-gray">
						{deeperNarrative.source === 'ai'
							? 'Written by MOONDAY from this week’s numbers only.'
							: 'MOONDAY kept the simple summary this time.'}
					</p>
				{/if}

				<div class="mt-3 flex flex-wrap items-center gap-2">
					<button
						type="button"
						onclick={reflectDeeper}
						disabled={narrativeLoading}
						class="min-h-11 rounded-lg border border-violet-glow/25 px-3 text-sm font-semibold text-violet-glow hover:bg-violet-glow/10 disabled:opacity-50 md:min-h-9"
						>{narrativeLoading ? 'Reflecting…' : 'Reflect a little deeper'}</button
					>
				</div>
				<p class="mt-3 text-xs text-slate-gray">
					Based on your check-ins and chat tone. A pattern, not a diagnosis.
				</p>
			</section>
		{/if}
	</div>

	<!-- Mood Trend Visual Chart Section -->
	<div
		class="bg-soft-dark-blue border border-slate-gray/10 rounded-3xl p-5 md:p-6 space-y-4 shadow-xl"
	>
		<div class="flex flex-wrap items-start justify-between gap-3">
			<div>
				<h2 class="text-sm font-bold text-soft-white">Mood trend</h2>
				<p class="text-xs text-slate-gray">{trendDescription} · −5 to 5 scale</p>
			</div>

			<div
				class="flex rounded-xl border border-cyan-glow/10 bg-deep-navy/55 p-1"
				aria-label="Mood trend range"
			>
				{#each trendRanges as range (range.value)}
					<button
						type="button"
						onclick={() => (trendRange = range.value)}
						aria-pressed={trendRange === range.value}
						class="min-h-11 rounded-lg px-3 text-sm font-semibold md:min-h-8 transition-colors {trendRange ===
						range.value
							? 'bg-cyan-glow/15 text-cyan-glow'
							: 'text-slate-gray hover:text-pale-silver'}"
					>
						{range.label}
					</button>
				{/each}
			</div>
		</div>

		<div class="flex justify-end gap-4 text-xs text-slate-gray">
			<div class="flex items-center gap-1.5">
				<span class="h-2 w-2 rounded-full" style:background-color={POSITIVE_HEX}></span>
				<span>Lighter</span>
			</div>
			<div class="flex items-center gap-1.5">
				<span class="h-2 w-2 rounded-full" style:background-color={NEGATIVE_HEX}></span>
				<span>Heavier</span>
			</div>
		</div>

		<!-- SVG Line Graph -->
		<div
			class="relative w-full overflow-hidden bg-deep-navy/30 rounded-2xl border border-slate-gray/5 p-2"
		>
			{#if chartPoints.length > 0}
				<svg viewBox="0 0 {width} {height}" class="w-full h-auto">
					<!-- Helper Grid Lines -->
					<line
						x1={padding}
						y1={height / 2}
						x2={width - padding}
						y2={height / 2}
						style="stroke: var(--color-border-subtle, var(--color-slate-gray))"
						stroke-width="1"
						stroke-dasharray="3,3"
					/>
					<line
						x1={padding}
						y1={padding}
						x2={width - padding}
						y2={padding}
						style="stroke: var(--color-border-subtle, var(--color-slate-gray))"
						stroke-width="1"
					/>
					<line
						x1={padding}
						y1={height - padding}
						x2={width - padding}
						y2={height - padding}
						style="stroke: var(--color-border-subtle, var(--color-slate-gray))"
						stroke-width="1"
					/>

					<!-- Glow effect definition -->
					<defs>
						<filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
							<feGaussianBlur stdDeviation="4" result="blur" />
							<feComposite in="SourceGraphic" in2="blur" operator="over" />
						</filter>
					</defs>

					<!-- Connection Path Line -->
					{#if linePath}
						<path
							d={linePath}
							fill="none"
							stroke="url(#lineGradient)"
							stroke-width="3"
							stroke-linecap="round"
							stroke-linejoin="round"
							filter="url(#glow)"
						/>

						<!-- Gradient for the line -->
						<linearGradient id="lineGradient" x1="0%" y1="0%" x2="100%" y2="0%">
							<stop offset="0%" stop-color={POSITIVE_HEX} />
							<stop offset="50%" stop-color={NEUTRAL_HEX} />
							<stop offset="100%" stop-color={NEGATIVE_HEX} />
						</linearGradient>
					{/if}

					<!-- Point Markers & Text Labels -->
					{#each chartPoints as pt (pt.timestamp)}
						<g class="group/point">
							<title
								>{pt.axisLabel}: {formatScore(pt.score)} mood score · {pt.count} check-in{pt.count ===
								1
									? ''
									: 's'}</title
							>
							<!-- Hover expanding circle -->
							<circle
								cx={pt.x}
								cy={pt.y}
								r="8"
								style="fill: var(--color-cyan-glow)"
								fill-opacity="0.2"
								class="scale-0 group-hover/point:scale-100 transition-transform duration-200 origin-center"
							/>
							<!-- Inner marker -->
							<circle
								cx={pt.x}
								cy={pt.y}
								r="4"
								fill={pt.score >= 0 ? POSITIVE_HEX : NEGATIVE_HEX}
								style="stroke: var(--color-deep-navy)"
								stroke-width="1.5"
							/>

							<!-- Value/Emoji Popup on Hover -->
							<text
								x={pt.x}
								y={pt.y - 10}
								text-anchor="middle"
								font-size="8"
								style="fill: var(--color-pale-silver)"
								class="font-bold opacity-0 group-hover/point:opacity-100 transition-opacity duration-200"
							>
								{formatScore(pt.score)}
							</text>

							<!-- Date Label below point -->
							<text
								x={pt.x}
								y={height - 8}
								text-anchor="middle"
								font-size="7"
								style="fill: var(--color-slate-gray)"
								class="tabular-nums"
							>
								{pt.axisLabel}
							</text>
						</g>
					{/each}
				</svg>
			{:else}
				<div class="flex h-28 flex-col items-center justify-center text-center text-slate-gray">
					<p class="text-sm font-semibold text-pale-silver">
						No check-ins in this {trendRange} view.
					</p>
					<p class="mt-0.5 text-xs">Try another range, or add a mood check-in from Home.</p>
				</div>
			{/if}
		</div>

		{#if moonPoints.length > 0}
			<div class="space-y-2">
				<ol aria-label="Mood moons" class="flex flex-wrap gap-2">
					{#each moonPoints as pt (pt.timestamp)}
						<li
							class="h-6 w-6 rounded-full sm:h-7 sm:w-7"
							style:box-shadow="0 0 0 2px {pt.hex}"
							title="{pt.axisLabel}: {pt.display}"
						>
							<AvatarMoonStatic
								affect={{ label: pt.emotion, confidence: 1 }}
								class="h-full w-full"
							/>
							<span class="sr-only"
								>{pt.axisLabel}: {pt.display}, score {formatScore(pt.score)}</span
							>
						</li>
					{/each}
				</ol>
				<p class="text-xs text-slate-gray">Each moon shows that day's strongest feeling.</p>
			</div>
		{/if}
	</div>

	<!-- Timeline of reflections -->
	<div class="space-y-4">
		<h2 class="text-sm font-bold text-soft-white select-none">Daily reflections</h2>

		<div class="space-y-4">
			{#each reflections as reflection (reflection.id)}
				<div
					class="bg-soft-dark-blue/70 border border-slate-gray/10 rounded-3xl p-5 md:p-6 space-y-3 relative hover:border-slate-gray/25 transition-colors duration-300"
				>
					<!-- Date Badge -->
					<div class="flex justify-between items-center">
						<span class="text-xs font-bold text-violet-glow tabular-nums"
							>{formatDate(reflection.date)}</span
						>
						<span
							class="text-xs bg-violet-glow/10 text-violet-glow border border-violet-glow/15 px-2 py-0.5 rounded-full font-semibold uppercase tracking-wider"
						>
							Reflection
						</span>
					</div>

					<!-- Reflection Title / Mood Summary -->
					<h3 class="text-base font-bold text-soft-white">{reflection.moodSummary}</h3>

					<!-- Companion Focus Card -->
					<div
						class="p-4 bg-violet-glow/10 border border-violet-glow/25 rounded-2xl flex gap-3 text-sm shadow-[0_0_24px_color-mix(in_srgb,var(--color-violet-glow)_8%,transparent)]"
					>
						<Lightbulb size={18} class="mt-0.5 shrink-0 text-moon-yellow" aria-hidden="true" />
						<div>
							<span class="font-bold text-moon-yellow block text-xs uppercase tracking-wider mb-1"
								>Suggested focus</span
							>
							<p class="text-soft-white leading-relaxed">{reflection.suggestedFocus}</p>
						</div>
					</div>

					<!-- Core text grids -->
					<div
						class="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm pt-2 border-t border-slate-gray/10"
					>
						<!-- Content -->
						<div class="space-y-1">
							<span class="font-bold text-slate-gray uppercase text-xs tracking-wider block"
								>Emotional summary</span
							>
							<p class="text-pale-silver leading-relaxed">{reflection.emotionalSummary}</p>
						</div>

						<!-- Content -->
						<div class="space-y-1">
							<span class="font-bold text-slate-gray uppercase text-xs tracking-wider block"
								>Highlights and events</span
							>
							<p class="text-pale-silver leading-relaxed">{reflection.importantEvents}</p>
						</div>
					</div>
				</div>
			{:else}
				<div
					class="rounded-3xl border border-dashed border-slate-gray/15 p-6 text-center text-sm text-slate-gray"
				>
					No daily reflections yet. Generate one after a mood check-in or a meaningful conversation.
				</div>
			{/each}
		</div>
	</div>
</div>

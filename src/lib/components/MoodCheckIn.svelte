<script lang="ts">
	import { moodStore, MOODS } from '$lib/stores/mood.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { emotionDisplay } from '$lib/emotion/palette';
	import MoodIcon from './MoodIcon.svelte';
	import { ChevronDown } from 'lucide-svelte';

	let { onCheckedIn } = $props<{
		onCheckedIn?: () => void;
	}>();

	// Unique per instance: the welcome tour embeds this form while the home page
	// may render its own copy underneath.
	const uid = $props.id();

	let checkInState = $derived(moodStore.currentCheckIn);
	// Nothing is selected until the person picks a chip, so a save never records a
	// feeling they did not choose.
	let picked = $state<string | null>(null);
	let showDetails = $state(false);
	let saving = $state(false);

	function handleMoodSelect(mood: (typeof MOODS)[number]) {
		picked = mood.label;
		moodStore.selectMood(mood.label);
		// Preview only: the moon reacts now, but nothing is recorded until "Save check-in".
		uiStore.setAffect({ label: mood.label, confidence: 1, moodScore: mood.score }, { force: true });
	}

	async function handleSubmit(event: Event) {
		event.preventDefault();
		if (!picked || saving) return;
		saving = true;
		try {
			await moodStore.submitCheckIn();
			uiStore.setNotice('Check-in saved. MOONDAY will carry this forward.');
			onCheckedIn?.();
		} finally {
			saving = false;
		}
	}
</script>

<form onsubmit={handleSubmit} class="space-y-4" aria-labelledby="{uid}-mood-check-in-heading">
	<div class="space-y-1">
		<h2 id="{uid}-mood-check-in-heading" class="font-display text-lg font-bold text-soft-white">
			How are you feeling right now?
		</h2>
		<p class="hidden text-sm text-slate-gray sm:block">Pick the closest one. Nuance is welcome.</p>
	</div>

	<div
		class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:thin] md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
		role="group"
		aria-label="Mood"
	>
		{#each MOODS as mood (mood.label)}
			{@const selected = picked === mood.label}
			<button
				type="button"
				onclick={() => handleMoodSelect(mood)}
				aria-label="I feel {emotionDisplay(mood.label).toLowerCase()}"
				aria-pressed={selected}
				style:--emotion={mood.hex}
				class="mood-chip inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-sm font-semibold transition-colors select-none"
				class:is-selected={selected}
			>
				<span class="mood-chip-icon" aria-hidden="true">
					<MoodIcon name={mood.icon} size={18} strokeWidth={1.8} />
				</span>
				<span>{emotionDisplay(mood.label)}</span>
			</button>
		{/each}
	</div>

	<div class="flex flex-wrap items-center gap-3">
		<button
			type="submit"
			disabled={!picked || saving}
			class="primary-action min-h-11 cursor-pointer rounded-xl px-5 text-sm font-bold active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
		>
			{saving ? 'Saving…' : 'Save check-in'}
		</button>
		<button
			type="button"
			onclick={() => (showDetails = !showDetails)}
			class="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-pale-silver transition-colors hover:text-soft-white"
			aria-expanded={showDetails}
			aria-controls="{uid}-mood-check-in-details"
		>
			<span>{showDetails ? 'Hide detail' : 'Add detail'}</span>
			<ChevronDown
				size={17}
				class="text-cyan-glow transition-transform {showDetails ? 'rotate-180' : ''}"
				aria-hidden="true"
			/>
		</button>
		{#if !picked}
			<span class="text-sm text-slate-gray">Choose a mood to save.</span>
		{/if}
	</div>

	{#if showDetails}
		<div id="{uid}-mood-check-in-details" class="dark-section space-y-5 rounded-2xl p-4">
			<div class="grid grid-cols-1 gap-5 sm:grid-cols-2">
				<div class="space-y-2">
					<div class="flex items-center justify-between text-sm font-semibold text-slate-gray">
						<label for="{uid}-mood-energy">Energy</label>
						<span class="font-bold text-cyan-glow tabular-nums">{checkInState.energyLevel} / 5</span
						>
					</div>
					<input
						id="{uid}-mood-energy"
						type="range"
						min="1"
						max="5"
						bind:value={moodStore.currentCheckIn.energyLevel}
						class="range-dark"
					/>
					<div class="flex justify-between text-xs text-slate-gray select-none">
						<span>Drained</span>
						<span>Buzzing</span>
					</div>
				</div>

				<div class="space-y-2">
					<div class="flex items-center justify-between text-sm font-semibold text-slate-gray">
						<label for="{uid}-mood-stress">Stress</label>
						<span class="font-bold text-soft-red tabular-nums">{checkInState.stressLevel} / 5</span>
					</div>
					<input
						id="{uid}-mood-stress"
						type="range"
						min="1"
						max="5"
						bind:value={moodStore.currentCheckIn.stressLevel}
						class="range-dark"
					/>
					<div class="flex justify-between text-xs text-slate-gray select-none">
						<span>At ease</span>
						<span>Stretched thin</span>
					</div>
				</div>
			</div>

			<div class="space-y-2">
				<label for="{uid}-reflection-note" class="block text-sm font-semibold text-slate-gray"
					>Note (optional)</label
				>
				<textarea
					id="{uid}-reflection-note"
					bind:value={moodStore.currentCheckIn.note}
					placeholder="Anything on your mind?"
					rows="3"
					class="w-full rounded-xl border border-slate-gray/10 bg-deep-navy p-3 text-sm text-soft-white placeholder-slate-gray transition-all duration-300 focus:border-cyan-glow/35"
				></textarea>
			</div>
		</div>
	{/if}
</form>

<style>
	.mood-chip {
		border-color: color-mix(in srgb, var(--color-cyan-glow) 10%, transparent);
		background-color: color-mix(in srgb, var(--color-deep-navy) 55%, transparent);
		color: var(--color-pale-silver);
	}

	.mood-chip-icon {
		color: var(--emotion);
	}

	.mood-chip:hover {
		border-color: color-mix(in srgb, var(--emotion) 45%, transparent);
	}

	.mood-chip.is-selected {
		border-color: var(--emotion);
		background-color: color-mix(in srgb, var(--emotion) 16%, transparent);
		color: var(--color-soft-white);
	}

	.mood-chip:focus-visible {
		outline: 2px solid var(--emotion);
		outline-offset: 2px;
	}
</style>

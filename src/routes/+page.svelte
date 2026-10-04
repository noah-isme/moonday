<script lang="ts">
	import { moodStore, MOODS } from '$lib/stores/mood.svelte';
	import MoodCheckIn from '$lib/components/MoodCheckIn.svelte';
	import MoodIcon from '$lib/components/MoodIcon.svelte';
	import AvatarMoon from '$lib/components/AvatarMoon.svelte';
	import BreatheWithMe from '$lib/components/BreatheWithMe.svelte';
	import { characterStore } from '$lib/stores/character.svelte';
	import { emotionDisplay } from '$lib/emotion/palette';
	import { MessageCircle, NotebookTabs, Wind } from 'lucide-svelte';
	import { resolveRoute } from '$app/paths';

	let breatheOpen = $state(false);

	let todayLog = $derived.by(() => {
		if (moodStore.logs.length === 0) return null;
		const todayStr = new Date().toDateString();
		return (
			moodStore.logs.find((log) => new Date(log.createdAt).toDateString() === todayStr) || null
		);
	});

	let todayMoodDetails = $derived.by(() => {
		if (!todayLog) return null;
		return MOODS.find((m) => m.label === todayLog.moodLabel) || null;
	});

	let greetingMessage = $derived.by(() => {
		const name = characterStore.activeCharacter.name;
		if (todayLog) {
			return `Glad you checked in today. ${name} is here whenever you want to talk it through.`;
		}
		return `I'm ${name}. Talk it out, or start with a quick check-in below.`;
	});
</script>

<div class="flex w-full flex-1 flex-col space-y-8 py-2">
	<section
		class="flex flex-col items-center gap-3 text-center md:gap-4"
		aria-labelledby="home-heading"
	>
		<!-- Sized wrapper: AvatarMoon's root is h-full w-full, so size comes from its parent. -->
		<div class="h-40 w-40 shrink-0 md:h-56 md:w-56">
			<AvatarMoon />
		</div>
		<div class="space-y-2">
			<p class="eyebrow hidden md:block">Your emotional navigator</p>
			<h1
				id="home-heading"
				class="font-display text-2xl font-extrabold tracking-[-0.04em] text-soft-white select-none sm:text-3xl md:text-5xl"
			>
				How’s your <span
					class="bg-gradient-to-r from-cyan-glow to-violet-glow bg-clip-text text-transparent"
					>inner weather?</span
				>
			</h1>
			<p class="mx-auto max-w-lg text-sm leading-relaxed text-slate-gray md:text-base">
				{greetingMessage}
			</p>
		</div>
		<div class="flex flex-col items-center gap-1.5">
			<a
				href={resolveRoute('/chat')}
				class="primary-action inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-6 text-base font-bold"
			>
				<MessageCircle size={18} aria-hidden="true" />
				<span>Talk to MOONDAY</span>
			</a>
			<p class="text-xs text-slate-gray">Picks up where you left off.</p>
			<button
				type="button"
				onclick={() => (breatheOpen = true)}
				aria-haspopup="dialog"
				class="mt-1 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-pale-silver hover:bg-soft-white/5"
			>
				<Wind size={16} aria-hidden="true" />
				<span>Breathe with me</span>
			</button>
		</div>
	</section>

	<BreatheWithMe bind:open={breatheOpen} />

	{#if !moodStore.checkedInToday}
		<section class="ambient-panel w-full rounded-[2rem] p-4 shadow-xl md:p-6">
			<MoodCheckIn />
		</section>
	{:else}
		<section
			class="ambient-panel w-full animate-[fadeIn_0.5s_ease-out] space-y-6 rounded-[2rem] p-6 text-center shadow-xl md:p-8"
			aria-labelledby="today-heading"
		>
			<div class="space-y-2">
				<span class="eyebrow block">Today's check-in</span>
				<h2 id="today-heading" class="font-display text-2xl font-bold text-soft-white">
					You checked in. Nice.
				</h2>
			</div>

			{#if todayLog && todayMoodDetails}
				<div class="dark-section flex flex-col items-center justify-center rounded-2xl p-6">
					<span class="mb-3" aria-hidden="true">
						<MoodIcon
							name={todayMoodDetails.icon}
							size={48}
							strokeWidth={1.4}
							color={todayMoodDetails.hex}
						/>
					</span>
					<span class="mb-1 text-lg font-bold text-soft-white"
						>{emotionDisplay(todayMoodDetails.label)}</span
					>

					<div
						class="mt-4 grid w-full max-w-xs grid-cols-2 gap-6 border-t border-slate-gray/10 pt-4 text-sm text-slate-gray"
					>
						<div class="text-center">
							<span class="mb-1 block text-sm text-slate-gray">Energy</span>
							<span class="font-semibold text-cyan-glow tabular-nums"
								>{todayLog.energyLevel} / 5</span
							>
						</div>
						<div class="text-center">
							<span class="mb-1 block text-sm text-slate-gray">Stress</span>
							<span class="font-semibold text-soft-red tabular-nums"
								>{todayLog.stressLevel} / 5</span
							>
						</div>
					</div>

					{#if todayLog.note}
						<div
							class="mt-4 w-full max-w-sm rounded-xl border border-slate-gray/10 bg-soft-dark-blue p-3 text-center text-sm text-pale-silver italic"
						>
							"{todayLog.note}"
						</div>
					{/if}
				</div>
			{/if}

			<p class="mx-auto max-w-sm text-sm leading-relaxed text-slate-gray">
				You can revisit check-ins in the Journal, or talk these feelings through with your
				companion.
			</p>

			<div class="flex justify-center">
				<a
					href={resolveRoute('/journal')}
					class="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-gray/10 bg-soft-dark-blue px-4 text-sm font-semibold text-soft-white transition-all duration-300 hover:bg-slate-gray/10"
				>
					<NotebookTabs size={17} aria-hidden="true" />
					<span>View Journal</span>
				</a>
			</div>
		</section>
	{/if}
</div>

<style>
	@keyframes fadeIn {
		from {
			opacity: 0;
			transform: translateY(8px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
</style>

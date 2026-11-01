<script lang="ts">
	import { tick } from 'svelte';
	import { resolveRoute } from '$app/paths';
	import Dialog from '$lib/components/Dialog.svelte';
	import MoodCheckIn from '$lib/components/MoodCheckIn.svelte';
	import {
		ONBOARDING_EMERGENCY_HINT,
		ONBOARDING_EMERGENCY_LABEL,
		ONBOARDING_MEMORIES_LINK_LABEL,
		ONBOARDING_STEPS
	} from '$lib/onboarding/copy';
	import { settingsStore } from '$lib/stores/settings.svelte';

	// Mounted by the root layout only while the tour is still pending, so it opens
	// as soon as it appears. Finishing, skipping and Escape all mark it complete,
	// which unmounts it; Settings can set the flag back to show it again.
	let open = $state(true);
	let stepIndex = $state(0);
	let nextButton = $state<HTMLButtonElement | null>(null);

	let step = $derived(ONBOARDING_STEPS[stepIndex]);
	let isLast = $derived(stepIndex === ONBOARDING_STEPS.length - 1);

	function complete() {
		settingsStore.setOnboardingCompleted(true);
	}

	function next(confirm: () => void) {
		if (isLast) {
			confirm();
			return;
		}
		stepIndex += 1;
	}

	async function back() {
		if (stepIndex === 0) return;
		stepIndex -= 1;
		// Back is not rendered on the first step; keep focus inside the dialog.
		if (stepIndex === 0) {
			await tick();
			nextButton?.focus();
		}
	}
</script>

<Dialog bind:open role="dialog" title={step.title} onconfirm={complete} oncancel={complete}>
	<div
		class="max-h-[55dvh] space-y-3 overflow-y-auto pr-1 text-sm leading-relaxed text-pale-silver"
	>
		<p class="text-xs font-semibold tracking-wide text-slate-gray uppercase">
			Step {stepIndex + 1} of {ONBOARDING_STEPS.length}
		</p>
		{#each step.paragraphs as paragraph (paragraph)}
			<p>{paragraph}</p>
		{/each}

		{#if step.id === 'memory'}
			<a
				href={resolveRoute('/memories')}
				class="inline-flex min-h-11 items-center font-semibold text-cyan-glow underline-offset-4 hover:underline md:min-h-9"
				>{ONBOARDING_MEMORIES_LINK_LABEL}</a
			>
		{:else if step.id === 'setup'}
			<div class="space-y-4 pt-1">
				<MoodCheckIn />
				<div class="space-y-2">
					<label
						class="block text-sm font-semibold text-slate-gray"
						for="onboarding-emergency-number">{ONBOARDING_EMERGENCY_LABEL}</label
					>
					<input
						id="onboarding-emergency-number"
						type="text"
						inputmode="tel"
						maxlength="24"
						autocomplete="off"
						value={settingsStore.localEmergencyNumber}
						oninput={(event) =>
							settingsStore.setLocalEmergencyNumber(
								(event.currentTarget as HTMLInputElement).value
							)}
						aria-describedby="onboarding-emergency-hint"
						class="w-full rounded-xl border border-border-subtle bg-surface-raised p-3 text-sm text-soft-white transition-all focus:border-violet-glow focus:ring-2 focus:ring-violet-glow/50 focus:outline-none"
					/>
					<p id="onboarding-emergency-hint" class="text-xs text-slate-gray">
						{ONBOARDING_EMERGENCY_HINT}
					</p>
				</div>
			</div>
		{/if}
	</div>

	{#snippet footer({ confirm, cancel })}
		<!-- "Next" comes first in the DOM so Dialog focuses it on open. -->
		<div class="flex flex-wrap items-center gap-3">
			<button
				bind:this={nextButton}
				type="button"
				onclick={() => next(confirm)}
				class="min-h-11 cursor-pointer rounded-xl bg-cyan-glow/90 px-5 text-sm font-semibold text-deep-navy transition-colors hover:bg-cyan-glow md:min-h-9"
			>
				{isLast ? 'Finish' : 'Next'}
			</button>
			{#if stepIndex > 0}
				<button
					type="button"
					onclick={back}
					class="min-h-11 cursor-pointer rounded-xl px-4 text-sm font-medium text-pale-silver transition-colors hover:bg-soft-white/5 md:min-h-9"
				>
					Back
				</button>
			{/if}
			<button
				type="button"
				onclick={cancel}
				class="ml-auto min-h-11 cursor-pointer rounded-xl px-4 text-sm font-medium text-slate-gray transition-colors hover:text-soft-white md:min-h-9"
			>
				Skip for now
			</button>
		</div>
	{/snippet}
</Dialog>

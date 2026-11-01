<script lang="ts">
	import { onMount } from 'svelte';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import Dialog from '$lib/components/Dialog.svelte';
	import ProfileSection from '$lib/components/settings/ProfileSection.svelte';
	import CompanionSection from '$lib/components/settings/CompanionSection.svelte';
	import SafetySection from '$lib/components/settings/SafetySection.svelte';
	import AppearanceSection from '$lib/components/settings/AppearanceSection.svelte';
	import AiSection from '$lib/components/settings/AiSection.svelte';
	import VoiceSection from '$lib/components/settings/VoiceSection.svelte';
	import ContinuitySection from '$lib/components/settings/ContinuitySection.svelte';
	import MemorySection from '$lib/components/settings/MemorySection.svelte';
	import DataSection from '$lib/components/settings/DataSection.svelte';
	import DangerZoneSection from '$lib/components/settings/DangerZoneSection.svelte';

	let { data, form } = $props<{
		data: { profile: unknown };
		form: { success?: boolean; error?: unknown; values?: unknown } | null;
	}>();

	let isSubmitting = $state(false);
	let clearDataDialogOpen = $state(false);
	let expandedSections = $state({
		profile: true,
		companion: false,
		ai: false,
		voice: false,
		continuity: false,
		memory: false,
		safety: false,
		appearance: false,
		data: false,
		privacy: false
	});

	onMount(() => {
		if (window.matchMedia('(min-width: 768px)').matches) {
			expandedSections = {
				profile: true,
				companion: true,
				ai: true,
				voice: true,
				continuity: true,
				memory: true,
				safety: true,
				appearance: true,
				data: true,
				privacy: true
			};
		}
	});

	function handleClearData() {
		clearDataDialogOpen = true;
	}

	function confirmClearData() {
		settingsStore.clearAllData();
	}
</script>

<div class="space-y-8 select-none w-full">
	<!-- Page Header -->
	<div class="space-y-2">
		<p class="eyebrow">Make it yours</p>
		<h1 class="font-display text-3xl font-extrabold tracking-tight text-soft-white">
			Tune your MOONDAY
		</h1>
		<p class="text-sm text-slate-gray">
			Adjust the personality, voice, intelligence, and privacy boundaries behind your companion.
		</p>
	</div>

	<ProfileSection
		bind:open={expandedSections.profile}
		bind:isSubmitting
		profile={data.profile}
		{form}
	/>
	<CompanionSection bind:open={expandedSections.companion} />
	<SafetySection bind:open={expandedSections.safety} />
	<AppearanceSection bind:open={expandedSections.appearance} />
	<AiSection bind:open={expandedSections.ai} />
	<VoiceSection bind:open={expandedSections.voice} />
	<ContinuitySection bind:open={expandedSections.continuity} />
	<MemorySection bind:open={expandedSections.memory} />
	<DataSection bind:open={expandedSections.data} />
	<DangerZoneSection bind:open={expandedSections.privacy} onClearData={handleClearData} />
</div>

<Dialog
	bind:open={clearDataDialogOpen}
	title="Permanently clear all local data?"
	description="This will wipe your conversation logs, check-in history, and saved memories from this browser. This action cannot be undone."
	variant="destructive"
	confirmLabel="Clear everything"
	onconfirm={confirmClearData}
/>

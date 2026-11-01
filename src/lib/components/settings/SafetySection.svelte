<script lang="ts">
	import { settingsStore } from '$lib/stores/settings.svelte';
	import SettingsSection from './SettingsSection.svelte';

	let { open = $bindable(false) } = $props<{ open?: boolean }>();
</script>

<SettingsSection bind:open id="safety" title="Safety">
	<label class="block text-xs text-slate-gray" for="local-emergency-number"
		>Local emergency number</label
	>
	<input
		id="local-emergency-number"
		type="text"
		inputmode="tel"
		maxlength="24"
		autocomplete="off"
		value={settingsStore.localEmergencyNumber}
		oninput={(event) =>
			settingsStore.setLocalEmergencyNumber((event.currentTarget as HTMLInputElement).value)}
		class="w-full p-3 text-sm bg-surface-raised border border-border-subtle rounded-xl text-soft-white focus:outline-none focus:ring-2 focus:ring-violet-glow/50 focus:border-violet-glow transition-all"
	/>
	<p class="text-xs text-slate-gray">
		Shown on the support card if MOONDAY notices you might be in danger. Leave empty to show generic
		wording.
	</p>
	<p class="text-xs text-slate-gray">
		Until you set a number, MOONDAY shows a general message instead of guessing one for your region.
	</p>
	<a
		class="inline-block text-xs text-violet-glow underline underline-offset-2"
		href="https://findahelpline.com"
		target="_blank"
		rel="noopener noreferrer">Find a helpline in your country (findahelpline.com)</a
	>
</SettingsSection>

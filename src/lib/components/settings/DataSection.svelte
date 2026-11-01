<script lang="ts">
	import { settingsStore } from '$lib/stores/settings.svelte';
	import SettingsSection from './SettingsSection.svelte';

	let { open = $bindable(false) } = $props<{ open?: boolean }>();
</script>

<SettingsSection bind:open title="Your data">
	<p class="text-xs text-slate-gray">
		Includes memories, journal, reflections and conversations. Keep the file private — it is your
		plaintext data.
	</p>
	<div class="flex flex-wrap gap-3 pt-1">
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a
			href="/api/export?format=json"
			download
			class="py-2.5 px-4 rounded-xl border border-border-subtle text-soft-white text-xs font-semibold tracking-wide hover:border-violet-glow/50 transition-all"
			>Download JSON</a
		>
		<a
			href="/api/export?format=markdown"
			download
			class="py-2.5 px-4 rounded-xl border border-border-subtle text-soft-white text-xs font-semibold tracking-wide hover:border-violet-glow/50 transition-all"
			>Download Markdown</a
		>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</div>
	<div class="border-t border-border-subtle pt-3">
		<button
			type="button"
			onclick={() => settingsStore.setOnboardingCompleted(false)}
			class="min-h-11 cursor-pointer rounded-xl border border-border-subtle px-4 text-xs font-semibold tracking-wide text-soft-white transition-all hover:border-violet-glow/50 md:min-h-9"
			>Show the welcome tour again</button
		>
		<p class="mt-2 text-xs text-slate-gray">
			A short look at what MOONDAY is, how memory suggestions work, and a few optional settings.
		</p>
	</div>
</SettingsSection>

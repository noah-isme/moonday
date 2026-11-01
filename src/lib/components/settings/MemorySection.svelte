<script lang="ts">
	import { settingsStore } from '$lib/stores/settings.svelte';
	import SettingsSection from './SettingsSection.svelte';

	let { open = $bindable(false) } = $props<{ open?: boolean }>();
</script>

<SettingsSection bind:open title="Memory" titleClass="text-pale-silver" bodyClass="pt-4 space-y-4">
	<div
		class="flex items-center justify-between gap-3 rounded-xl border border-slate-gray/10 bg-deep-navy/35 p-3"
	>
		<div>
			<p class="text-xs font-semibold text-pale-silver">Suggest memories for approval</p>
			<p class="text-xs text-slate-gray">
				During chats MOONDAY may suggest things worth remembering. Nothing is saved until you
				approve it on the Memories page.
			</p>
		</div>
		<button
			type="button"
			onclick={() => settingsStore.toggleMemoryExtraction()}
			aria-label="Suggest memories for approval"
			aria-pressed={settingsStore.memoryExtractionEnabled}
			class="w-9 h-5 shrink-0 rounded-full p-0.5 transition-colors {settingsStore.memoryExtractionEnabled
				? 'bg-violet-glow'
				: 'bg-slate-gray/30'}"
		>
			<div
				class="h-4 w-4 rounded-full border border-cyan-glow/35 bg-deep-navy transition-transform"
				class:translate-x-4={settingsStore.memoryExtractionEnabled}
			></div>
		</button>
	</div>
</SettingsSection>

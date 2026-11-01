<script lang="ts">
	import SettingsSection from './SettingsSection.svelte';

	let { open = $bindable(false), onClearData } = $props<{
		open?: boolean;
		onClearData: () => void;
	}>();
</script>

<SettingsSection bind:open title="Danger Zone" surface="danger">
	<p class="text-xs text-slate-gray">
		Wipe all cached profiles, chats, and reflections stored locally on your device.
	</p>

	<div class="pt-2 select-none">
		<button
			onclick={onClearData}
			class="py-2.5 px-4 rounded-xl border border-soft-red/20 text-soft-red bg-soft-red/5 hover:bg-soft-red/15 text-xs font-semibold tracking-wide transition-all duration-300 cursor-pointer"
		>
			Permanently Clear All Local Data
		</button>
	</div>
</SettingsSection>

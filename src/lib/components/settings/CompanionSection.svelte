<script lang="ts">
	import CharacterSelector from '$lib/components/CharacterSelector.svelte';
	import SettingsSection from './SettingsSection.svelte';

	let { open = $bindable(false) } = $props<{ open?: boolean }>();
</script>

<SettingsSection bind:open title="Companion Character Profile" surface="tinted">
	<p class="text-xs text-slate-gray">
		Select who navigates your feelings. Each character has unique tone, humor, and guidance
		patterns.
	</p>
	<div class="pt-2">
		<CharacterSelector />
	</div>
</SettingsSection>

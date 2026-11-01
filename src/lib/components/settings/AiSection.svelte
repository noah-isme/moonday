<script lang="ts">
	import ProviderSelector from '$lib/components/ProviderSelector.svelte';
	import SettingsSection from './SettingsSection.svelte';

	let { open = $bindable(false) } = $props<{ open?: boolean }>();
</script>

<SettingsSection bind:open title="AI Inference Settings" surface="tinted">
	<p class="text-xs text-slate-gray font-sans">
		Choose the backend engine that processes your daily conversations and performs cognitive task
		routing.
	</p>
	<div class="pt-2">
		<ProviderSelector />
	</div>
</SettingsSection>

<script lang="ts">
	import AvatarMoon from './AvatarMoon.svelte';

	// Self-contained still moon: no springs, no loop, never reads uiStore.
	let {
		affect,
		class: className = ''
	}: {
		affect?: { label: string; confidence: number };
		class?: string;
	} = $props();
</script>

<AvatarMoon mode="static" detail="compact" {affect} class={className} />

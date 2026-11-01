<script lang="ts" module>
	/** Opens or closes the CSS-only drawer driven by the page's `#conversation-history-toggle`. */
	export function setHistoryDrawer(open: boolean) {
		const toggle = document.getElementById(
			'conversation-history-toggle'
		) as HTMLInputElement | null;
		if (toggle) toggle.checked = open;
	}
</script>

<script lang="ts">
	import ConversationHistory from '$lib/components/ConversationHistory.svelte';
	import { X } from 'lucide-svelte';

	let { onSelect }: { onSelect: (id: string) => void } = $props();
</script>

<label
	for="conversation-history-toggle"
	class="absolute inset-0 z-30 hidden bg-deep-navy/70 backdrop-blur-sm peer-checked:block xl:hidden"
	aria-label="Close conversation history"
></label>
<aside
	class="absolute inset-y-0 left-0 z-40 hidden w-[min(320px,88vw)] overflow-hidden rounded-r-3xl border-r border-border-subtle shadow-2xl peer-checked:block xl:hidden"
	aria-label="Conversation history"
>
	<ConversationHistory {onSelect} />
	<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
	<label
		for="conversation-history-toggle"
		role="button"
		tabindex="0"
		onkeydown={(event) => {
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				setHistoryDrawer(false);
			}
		}}
		class="absolute top-3 right-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-gray hover:bg-soft-white/6 md:h-9 md:w-9"
		title="Close conversation history"
		aria-label="Close conversation history"
	>
		<X size={18} aria-hidden="true" />
	</label>
</aside>

<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		open = $bindable(false),
		children,
		trigger,
		placement = 'bottom-start',
		side = 'top'
	} = $props<{
		open?: boolean;
		children: Snippet;
		trigger: Snippet<
			[
				{
					onclick: () => void;
					'aria-haspopup': 'menu';
					'aria-expanded': boolean;
				}
			]
		>;
		placement?: 'bottom-start' | 'bottom-end';
		/** Which side of the trigger the content opens on. */
		side?: 'top' | 'bottom';
	}>();

	let triggerRef = $state<HTMLDivElement | null>(null);
	let contentRef = $state<HTMLDivElement | null>(null);

	function handleOpen() {
		open = !open;
	}

	function handleClose() {
		open = false;
	}

	function handleKeyDown(event: KeyboardEvent) {
		if (!open) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			handleClose();
		}
	}

	function handleClickOutside(event: MouseEvent) {
		if (!open) return;
		const target = event.target as Node;
		if (contentRef && !contentRef.contains(target) && triggerRef && !triggerRef.contains(target)) {
			handleClose();
		}
	}

	$effect(() => {
		if (!open) return;
		document.addEventListener('keydown', handleKeyDown);
		document.addEventListener('click', handleClickOutside, { capture: true });
		return () => {
			document.removeEventListener('keydown', handleKeyDown);
			document.removeEventListener('click', handleClickOutside, { capture: true });
		};
	});
</script>

<div class="relative inline-block" bind:this={triggerRef}>
	{@render trigger({
		onclick: handleOpen,
		'aria-haspopup': 'menu',
		'aria-expanded': open
	})}
</div>

{#if open}
	<div
		bind:this={contentRef}
		class="absolute z-40 {placement === 'bottom-end' ? 'right-0' : 'left-0'}"
		style={side === 'bottom' ? 'top: calc(100% + 0.5rem);' : 'bottom: calc(100% + 0.5rem);'}
	>
		{@render children()}
	</div>
{/if}

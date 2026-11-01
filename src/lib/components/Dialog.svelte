<script lang="ts">
	import { browser } from '$app/environment';
	import { tick, type Snippet } from 'svelte';

	let {
		open = $bindable(false),
		title,
		description,
		variant = 'default',
		role = 'alertdialog',
		confirmLabel = 'Confirm',
		cancelLabel = 'Cancel',
		onconfirm,
		oncancel,
		children,
		footer,
		trigger
	} = $props<{
		open?: boolean;
		title: string;
		description?: string;
		variant?: 'default' | 'destructive';
		/** `alertdialog` for confirmations (default); `dialog` for non-urgent content such as a tour. */
		role?: 'alertdialog' | 'dialog';
		confirmLabel?: string;
		cancelLabel?: string;
		onconfirm?: () => void;
		oncancel?: () => void;
		children?: Snippet;
		/**
		 * Replaces the default Cancel/Confirm row. `confirm` and `cancel` run the same
		 * paths as the default buttons (callback, close, focus handling). On open, focus
		 * moves to the first enabled button inside this footer.
		 */
		footer?: Snippet<[{ confirm: () => void; cancel: () => void }]>;
		trigger?: Snippet<
			[
				{
					onclick: () => void;
					'aria-haspopup': 'dialog';
					'aria-expanded': boolean;
				}
			]
		>;
	}>();

	let dialogRef = $state<HTMLDivElement | null>(null);
	let previouslyFocused = $state<Element | null>(null);
	let confirmButtonRef = $state<HTMLButtonElement | null>(null);
	let footerRef = $state<HTMLDivElement | null>(null);
	let dialogWasOpen = $state(false);

	function focusInitial() {
		if (footer) {
			footerRef?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
			return;
		}
		confirmButtonRef?.focus();
	}

	function handleOpen() {
		if (browser) previouslyFocused = document.activeElement;
		open = true;
		if (browser) document.documentElement.classList.add('overflow-hidden');
		void tick().then(focusInitial);
	}

	function handleClose(returnFocus = true) {
		open = false;
		if (browser) document.documentElement.classList.remove('overflow-hidden');
		const element = previouslyFocused;
		if (returnFocus && browser && element instanceof HTMLElement) {
			void tick().then(() => element.focus());
		}
		previouslyFocused = null;
	}

	function handleConfirm() {
		onconfirm?.();
		handleClose(false);
	}

	function handleCancel() {
		oncancel?.();
		handleClose(true);
	}

	function handleKeyDown(event: KeyboardEvent) {
		if (!open) return;

		if (event.key === 'Escape') {
			event.preventDefault();
			handleCancel();
			return;
		}

		if (event.key === 'Tab' && dialogRef) {
			const focusable = dialogRef.querySelectorAll<HTMLElement>(
				'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
			);
			const elements = Array.from(focusable).filter((el) => !el.hasAttribute('disabled'));
			if (elements.length === 0) return;

			const first = elements.at(0)!;
			const last = elements.at(-1)!;

			if (event.shiftKey && document.activeElement === first) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first.focus();
			}
		}
	}

	$effect(() => {
		if (!browser) return;
		if (!open) {
			document.documentElement.classList.remove('overflow-hidden');
			dialogWasOpen = false;
			return;
		}
		if (!dialogWasOpen) {
			// Dialogs are commonly opened through a bound `open` prop rather than
			// the optional trigger snippet. Capture the active control and move
			// focus into the dialog for both entry paths.
			previouslyFocused ??= document.activeElement;
			dialogWasOpen = true;
			void tick().then(focusInitial);
			document.documentElement.classList.add('overflow-hidden');
		}
		document.addEventListener('keydown', handleKeyDown);
		return () => {
			document.removeEventListener('keydown', handleKeyDown);
		};
	});
</script>

{#if trigger}
	{@render trigger({
		onclick: handleOpen,
		'aria-haspopup': 'dialog',
		'aria-expanded': open
	})}
{/if}

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center p-4"
		role="presentation"
		onclick={(e) => {
			if (e.target === e.currentTarget) handleCancel();
		}}
	>
		<div class="absolute inset-0 bg-deep-navy/80 backdrop-blur-sm"></div>
		<div
			bind:this={dialogRef}
			{role}
			aria-modal="true"
			aria-labelledby="dialog-title"
			aria-describedby={description ? 'dialog-description' : undefined}
			class="relative w-full max-w-md overflow-hidden rounded-3xl border border-cyan-glow/10 bg-soft-dark-blue p-6 shadow-2xl"
		>
			<h2 id="dialog-title" class="text-lg font-semibold text-soft-white">
				{title}
			</h2>
			{#if description}
				<p id="dialog-description" class="mt-2 text-sm leading-relaxed text-pale-silver">
					{description}
				</p>
			{/if}
			{#if children}
				<div class="mt-4">
					{@render children()}
				</div>
			{/if}
			{#if footer}
				<div bind:this={footerRef} class="mt-6">
					{@render footer({ confirm: handleConfirm, cancel: handleCancel })}
				</div>
			{:else}
				<div class="mt-6 flex justify-end gap-3">
					<button
						type="button"
						onclick={handleCancel}
						class="rounded-xl px-4 py-2 text-sm font-medium text-pale-silver transition-colors hover:bg-soft-white/5"
					>
						{cancelLabel}
					</button>
					<button
						bind:this={confirmButtonRef}
						type="button"
						onclick={handleConfirm}
						class="rounded-xl px-4 py-2 text-sm font-semibold text-soft-white transition-colors {variant ===
						'destructive'
							? 'bg-soft-red/90 hover:bg-soft-red'
							: 'bg-cyan-glow/90 hover:bg-cyan-glow text-deep-navy'}"
					>
						{confirmLabel}
					</button>
				</div>
			{/if}
		</div>
	</div>
{/if}

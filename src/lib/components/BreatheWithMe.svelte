<script lang="ts">
	import { onDestroy, tick, untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { beforeNavigate } from '$app/navigation';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { SESSION_MS, breathPhase, sessionSecondsLeft } from '$lib/breathing/session';
	import AvatarMoon from '$lib/components/AvatarMoon.svelte';

	let { open = $bindable(false) }: { open?: boolean } = $props();

	/** How long the closing line stays up after a full session. */
	const DONE_MS = 2500;

	const uid = $props.id();
	let dialogRef = $state<HTMLDivElement | null>(null);
	let stopButton = $state<HTMLButtonElement | null>(null);
	let now = $state(Date.now());
	let done = $state(false);
	let previouslyFocused: Element | null = null;
	let doneTimer: ReturnType<typeof setTimeout> | null = null;

	const elapsed = $derived(
		uiStore.breathing.active ? Math.max(0, now - uiStore.breathing.startedAt) : 0
	);
	const phase = $derived(breathPhase(elapsed));
	const secondsLeft = $derived(sessionSecondsLeft(elapsed, SESSION_MS));
	const guide = $derived(
		done
			? 'Nice. Take that with you.'
			: `${phase.phase === 'in' ? 'Breathe in…' : 'Breathe out…'} ${phase.secondsLeft}`
	);
	const remaining = $derived(
		`${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')} left`
	);

	function start() {
		previouslyFocused = document.activeElement;
		done = false;
		now = Date.now();
		uiStore.startBreathing(SESSION_MS);
		void tick().then(() => stopButton?.focus());
	}

	function finish() {
		if (doneTimer) clearTimeout(doneTimer);
		doneTimer = null;
		uiStore.stopBreathing();
		const element = previouslyFocused;
		previouslyFocused = null;
		if (element instanceof HTMLElement) void tick().then(() => element.focus());
	}

	function close() {
		open = false;
	}

	function complete() {
		done = true;
		uiStore.stopBreathing();
		doneTimer = setTimeout(close, DONE_MS);
	}

	// Session lifetime follows `open`; the cleanup also runs when the component is destroyed.
	$effect(() => {
		if (!open) return;
		untrack(start);
		return () => untrack(finish);
	});

	// Wall clock for the countdown while the session runs.
	$effect(() => {
		if (!open || done) return;
		const id = setInterval(() => {
			now = Date.now();
			if (uiStore.breathing.active && now - uiStore.breathing.startedAt >= SESSION_MS) {
				complete();
			}
		}, 200);
		return () => clearInterval(id);
	});

	// A route change must never leave the session running (it would freeze every other moon).
	beforeNavigate(() => {
		if (open) close();
	});

	onDestroy(() => {
		if (doneTimer) clearTimeout(doneTimer);
		uiStore.stopBreathing();
	});

	function handleKeyDown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			close();
			return;
		}
		if (event.key === 'Tab' && dialogRef) {
			const elements = Array.from(
				dialogRef.querySelectorAll<HTMLElement>(
					'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
				)
			).filter((el) => !el.hasAttribute('disabled'));
			if (elements.length === 0) return;
			const first = elements.at(0)!;
			const last = elements.at(-1)!;
			if (!dialogRef.contains(document.activeElement)) {
				event.preventDefault();
				first.focus();
			} else if (event.shiftKey && document.activeElement === first) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first.focus();
			}
		}
	}
</script>

<svelte:window onkeydown={open ? handleKeyDown : undefined} />

{#if open}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<div class="absolute inset-0 bg-deep-navy/90 backdrop-blur-md" aria-hidden="true"></div>
		<div
			bind:this={dialogRef}
			role="dialog"
			aria-modal="true"
			aria-labelledby="{uid}-title"
			aria-describedby="{uid}-description"
			class="relative flex w-full max-w-sm flex-col items-center gap-5 text-center"
		>
			<h2 id="{uid}-title" class="font-display text-xl font-bold text-soft-white">
				Breathe with me
			</h2>
			<p id="{uid}-description" class="text-sm leading-relaxed text-pale-silver">
				A minute to settle. Follow the ring: in for 4, out for 6. You can stop anytime.
			</p>

			<div class="h-48 w-48 shrink-0">
				{#if done || prefersReducedMotion.current}
					<!-- Reduced motion: the countdown text below is the guide. -->
					<AvatarMoon mode="static" />
				{:else}
					<AvatarMoon breathingHost decorative />
				{/if}
			</div>

			<p
				class="font-display min-h-8 text-2xl font-semibold text-soft-white tabular-nums"
				aria-live="polite"
				aria-atomic="true"
			>
				{guide}
			</p>
			{#if !done}
				<p class="text-xs text-slate-gray tabular-nums">{remaining}</p>
			{/if}

			<button
				bind:this={stopButton}
				type="button"
				onclick={close}
				class="min-h-11 rounded-xl border border-border-subtle px-6 text-sm font-semibold text-pale-silver hover:bg-soft-white/5"
			>
				{done ? 'Close' : 'Stop'}
			</button>
		</div>
	</div>
{/if}

<script lang="ts">
	import VoiceButton from './VoiceButton.svelte';
	import Popover from './Popover.svelte';
	import { voiceStore } from '$lib/stores/voice.svelte';
	import { chatStore } from '$lib/stores/chat.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { shouldSubmitOnEnter } from '$lib/chat/composer';
	import { BrainCircuit, Globe2, LoaderCircle, Paperclip, Send, Sparkles, X } from 'lucide-svelte';

	let {
		onSend,
		isThinking = false,
		doNotRemember = false,
		onToggleDoNotRemember,
		onAddContext,
		onAddCoViewer
	} = $props<{
		onSend: (text: string) => void;
		isThinking?: boolean;
		doNotRemember?: boolean;
		onToggleDoNotRemember?: () => void;
		onAddContext?: () => void;
		onAddCoViewer?: () => void;
	}>();

	let textValue = $state('');
	let contextMenuOpen = $state(false);
	let textarea = $state<HTMLTextAreaElement | null>(null);

	function closeContextMenu() {
		contextMenuOpen = false;
	}

	// Grow with the message instead of scrolling inside a one-line slot. Reset to
	// auto first so the box also shrinks back when text is deleted; max-h-36 caps it.
	$effect(() => {
		// Referenced so the effect re-runs as the message changes.
		void textValue;
		if (!textarea) return;
		textarea.style.height = 'auto';
		textarea.style.height = `${textarea.scrollHeight}px`;
	});

	// A focused composer reads as "listening" on the moon. Unmounting while focused
	// fires no blur, so clear the flag on teardown as well.
	$effect(() => () => uiStore.setComposerFocused(false));

	// Handle sending messages
	function handleSend() {
		if (!textValue.trim() || isThinking) return;
		onSend(textValue);
		textValue = '';
	}

	// Submit on Enter key (without Shift)
	function handleKeyDown(event: KeyboardEvent) {
		if (shouldSubmitOnEnter(event)) {
			event.preventDefault();
			handleSend();
		}
	}

	// Update textValue with microphone transcripts in real-time
	function handleTranscript(transcript: string) {
		textValue = transcript;
	}

	function discardTranscript() {
		voiceStore.stopListening();
		voiceStore.transcript = '';
		textValue = '';
	}
</script>

<div
	class="relative rounded-3xl border border-cyan-glow/12 composer-shell p-2.5 transition-colors focus-within:border-cyan-glow/40"
>
	{#if voiceStore.isListening || voiceStore.isTranscribing || voiceStore.transcript.trim() || voiceStore.isPreparingSpeech}
		<div
			class="mb-2 flex items-center justify-between gap-3 rounded-2xl bg-deep-navy/35 px-3 py-2 text-xs"
			aria-live="polite"
		>
			<p
				class="flex items-center gap-2 {voiceStore.isListening
					? 'text-cyan-glow'
					: 'text-slate-gray'}"
			>
				<Sparkles size={14} aria-hidden="true" />
				{voiceStore.isPreparingSpeech
					? 'MOONDAY is preparing your voice…'
					: voiceStore.isTranscribing
						? 'Transcribing your recording…'
						: voiceStore.isListening
							? voiceStore.recognitionState === 'starting'
								? 'Starting microphone…'
								: 'Listening… tap the microphone when you are done.'
							: 'Transcript ready to review.'}
			</p>
			{#if voiceStore.transcript.trim() && !voiceStore.isListening}
				<button
					type="button"
					onclick={discardTranscript}
					class="min-h-11 px-2 text-slate-gray hover:text-pale-silver md:min-h-0"
				>
					Discard
				</button>
			{/if}
		</div>
	{/if}

	<div class="flex items-end gap-1.5">
		<div class="flex shrink-0 items-center gap-1">
			<VoiceButton onTranscript={handleTranscript} />
			<Popover bind:open={contextMenuOpen} placement="bottom-start">
				{#snippet trigger({
					onclick,
					'aria-haspopup': ariaHasPopup,
					'aria-expanded': ariaExpanded
				})}
					<button
						type="button"
						{onclick}
						aria-haspopup={ariaHasPopup}
						aria-expanded={ariaExpanded}
						class="composer-icon"
						title="Add an image, link, or shared context"
						aria-label="Add an image, link, or shared context"
					>
						<Paperclip size={19} aria-hidden="true" />
					</button>
				{/snippet}
				{#if contextMenuOpen}
					<div
						class="grid min-w-48 gap-1 rounded-2xl border border-cyan-glow/12 bg-soft-dark-blue p-1.5 text-xs shadow-2xl"
						role="menu"
						aria-label="Add context"
					>
						<button
							type="button"
							role="menuitem"
							onclick={() => {
								closeContextMenu();
								onAddContext?.();
							}}
							class="rounded-xl px-3 py-2.5 text-left text-pale-silver hover:bg-soft-white/6"
						>
							Add image or link
						</button>
						<button
							type="button"
							role="menuitem"
							onclick={() => {
								closeContextMenu();
								onAddCoViewer?.();
							}}
							class="rounded-xl px-3 py-2.5 text-left text-pale-silver hover:bg-soft-white/6"
						>
							Bring something you saw
						</button>
					</div>
				{/if}
			</Popover>
		</div>

		<textarea
			bind:this={textarea}
			bind:value={textValue}
			onkeydown={handleKeyDown}
			onfocus={() => uiStore.setComposerFocused(true)}
			onblur={() => uiStore.setComposerFocused(false)}
			placeholder={voiceStore.isListening ? 'Listening…' : 'Share a thought…'}
			rows="1"
			class="max-h-36 min-h-11 flex-1 resize-none overflow-y-auto bg-transparent px-3 py-2.5 text-base leading-6 text-soft-white placeholder:text-slate-gray"
		></textarea>

		<div class="flex shrink-0 items-center gap-1">
			<button
				type="button"
				onclick={onToggleDoNotRemember}
				class="composer-icon mobile-secondary-tool {doNotRemember ? 'active-private' : ''}"
				title={doNotRemember
					? 'Memory suggestions are off for this message'
					: "Don't suggest memories from this message"}
				aria-label={doNotRemember
					? 'Memory suggestions are off for this message'
					: "Don't suggest memories from this message"}
				aria-pressed={doNotRemember}
			>
				<BrainCircuit size={18} aria-hidden="true" />
			</button>
			<button
				type="button"
				onclick={() => chatStore.toggleWebSearch()}
				class="composer-icon mobile-secondary-tool {chatStore.isWebSearchEnabled
					? 'active-research'
					: ''}"
				title={chatStore.isWebSearchEnabled ? 'Web research enabled' : 'Enable web research'}
				aria-label={chatStore.isWebSearchEnabled ? 'Disable web research' : 'Enable web research'}
				aria-pressed={chatStore.isWebSearchEnabled}
			>
				<Globe2 size={19} aria-hidden="true" />
			</button>
			<button
				type="button"
				onclick={handleSend}
				disabled={!textValue.trim() || isThinking}
				class="flex h-11 w-11 items-center justify-center rounded-full md:h-10 md:w-10 send-button border border-cyan-glow/30 transition-all hover:scale-105 disabled:scale-100 disabled:bg-deep-navy/50 disabled:text-slate-gray disabled:shadow-none"
				title="Send message"
				aria-label="Send message"
			>
				{#if isThinking}
					<LoaderCircle size={19} class="animate-spin" aria-hidden="true" />
				{:else}
					<Send size={19} aria-hidden="true" />
				{/if}
			</button>
		</div>
	</div>

	{#if doNotRemember}
		<p class="mt-2 px-3 text-xs text-slate-gray">
			This message won't be used for memory suggestions.
		</p>
	{/if}

	{#if voiceStore.errorMessage}
		<div
			class="mt-2 flex items-center justify-between gap-3 px-3 text-xs text-soft-red"
			role="alert"
		>
			<span>{voiceStore.errorMessage}</span>
			<button
				type="button"
				onclick={() => (voiceStore.errorMessage = null)}
				class="inline-flex h-11 w-11 items-center justify-center text-slate-gray hover:text-pale-silver md:h-8 md:w-8"
				aria-label="Dismiss voice error"
			>
				<X size={15} aria-hidden="true" />
			</button>
		</div>
	{/if}
</div>

<style>
	.composer-shell {
		background: linear-gradient(
			145deg,
			color-mix(in srgb, var(--color-surface-raised) 96%, transparent),
			color-mix(in srgb, var(--color-surface-sunken) 96%, transparent)
		);
		box-shadow: 0 16px 44px color-mix(in srgb, var(--color-shadow) 55%, transparent);
	}

	.composer-shell:focus-within {
		box-shadow: 0 0 30px color-mix(in srgb, var(--color-glow-cyan) 7%, transparent);
	}

	/* Filled send button: the deep teal gradient keeps white text readable in both themes. */
	.send-button {
		background: linear-gradient(
			135deg,
			color-mix(in srgb, var(--color-cyan-glow) 45%, var(--color-deep-navy)),
			color-mix(in srgb, var(--color-cyan-glow) 30%, var(--color-surface-raised))
		);
		color: var(--color-soft-white);
		box-shadow: 0 0 22px color-mix(in srgb, var(--color-cyan-glow) 20%, transparent);
	}

	.send-button:disabled {
		background: color-mix(in srgb, var(--color-deep-navy) 50%, transparent);
		color: var(--color-slate-gray);
		box-shadow: none;
	}

	.composer-icon {
		display: inline-flex;
		width: 2.5rem;
		height: 2.5rem;
		align-items: center;
		justify-content: center;
		border-radius: 9999px;
		color: var(--color-slate-gray);
		transition:
			color 160ms ease,
			background-color 160ms ease;
	}

	.composer-icon:hover {
		background: color-mix(in srgb, var(--color-soft-white) 6%, transparent);
		color: var(--color-pale-silver);
	}

	.active-private {
		background: color-mix(in srgb, var(--color-glow-cyan) 12%, transparent);
		color: var(--color-cyan-glow);
	}

	.active-research {
		background: color-mix(in srgb, var(--color-glow-violet) 15%, transparent);
		color: var(--color-violet-glow);
	}

	@media (max-width: 767px) {
		/* 44px touch targets on phones and small tablets. */
		.composer-icon {
			width: 2.75rem;
			height: 2.75rem;
		}
	}

	@media (max-width: 639px) {
		.mobile-secondary-tool {
			display: none;
		}
	}
</style>

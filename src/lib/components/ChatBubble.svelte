<script lang="ts">
	import type { ChatMessage } from '$lib/stores/chat.svelte';
	import { chatStore } from '$lib/stores/chat.svelte';
	import { memoryStore } from '$lib/stores/memory.svelte';
	import { voiceStore } from '$lib/stores/voice.svelte';
	import { fade } from 'svelte/transition';
	import { renderSafeMarkdown } from './markdown';
	import { RESPONSE_FEEDBACK_LABELS, type ResponseFeedbackType } from '$lib/types/feedback';
	import AvatarMoonStatic from './AvatarMoonStatic.svelte';
	import {
		UNKNOWN_CONFIDENCE,
		emotionHex,
		emotionTagCopy,
		isEmotionLabel
	} from '$lib/emotion/palette';
	import Popover from './Popover.svelte';
	import MoodIcon from './MoodIcon.svelte';
	import SupportCard from './SupportCard.svelte';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import { SHARED_CONTEXT_NOTE } from '$lib/chat/shared-context';
	import {
		Bookmark,
		ChevronDown,
		Film,
		GitBranch,
		Image as ImageIcon,
		Link as LinkIcon,
		MoreHorizontal,
		Pencil,
		RefreshCw,
		SlidersHorizontal,
		ThumbsDown,
		ThumbsUp,
		Volume2,
		VolumeX,
		X
	} from 'lucide-svelte';

	let {
		message,
		characterName = 'MOONDAY',
		isLastAssistant = false
	} = $props<{
		message: ChatMessage;
		characterName?: string;
		isLastAssistant?: boolean;
	}>();

	let isEditing = $state(false);
	let editedContent = $state('');
	let feedbackOpen = $state(false);
	let isClearingFeedback = $state(false);
	// "Thanks" shows only right after a rating is saved, then settles into the rated line.
	let thanksVisible = $state(false);
	let thanksTimer: ReturnType<typeof setTimeout> | undefined;
	const THANKS_MS = 4000;
	let adjustMenuOpen = $state(false);
	let moreMenuOpen = $state(false);
	// Mobile-only: the adjust options expand inside the "More response actions" menu.
	let moreAdjustOpen = $state(false);

	$effect(() => {
		if (!moreMenuOpen) moreAdjustOpen = false;
	});

	$effect(() => () => clearTimeout(thanksTimer));

	const responseAdjustments = [
		['Shorter', 'Please make your previous response shorter and clearer.'],
		[
			'Warmer',
			'Please make your previous response warmer and more reassuring, without becoming dramatic.'
		],
		[
			'Funnier',
			'Please make your previous response a little funnier and lightly witty, never mean.'
		],
		['More direct', 'Please make your previous response more direct and concise.'],
		['More practical', 'Please turn your previous response into practical next steps.'],
		['Go deeper', 'Please go deeper on your previous response.']
	] as const;

	const NEGATIVE_FEEDBACK: ResponseFeedbackType[] = [
		'not_helpful',
		'too_long',
		'too_generic',
		'too_much_humor',
		'wrong_language'
	];

	const ratedLabel = $derived(
		message.feedbackType
			? RESPONSE_FEEDBACK_LABELS[message.feedbackType as ResponseFeedbackType]
			: null
	);

	// Changing a rating offers every option; a first "Needs work" offers the negative ones.
	const feedbackOptions = $derived<ResponseFeedbackType[]>(
		message.feedbackType ? ['helpful', ...NEGATIVE_FEEDBACK] : NEGATIVE_FEEDBACK
	);

	async function submitFeedback(type: ResponseFeedbackType) {
		if (!message.persisted) return;
		const saved = await chatStore.recordResponseFeedback(message.id, type);
		if (saved) {
			feedbackOpen = false;
			thanksVisible = true;
			clearTimeout(thanksTimer);
			thanksTimer = setTimeout(() => (thanksVisible = false), THANKS_MS);
		}
	}

	async function clearFeedback() {
		if (!message.persisted || isClearingFeedback) return;
		isClearingFeedback = true;
		const cleared = await chatStore.clearResponseFeedback(message.id);
		isClearingFeedback = false;
		if (cleared) {
			feedbackOpen = false;
			thanksVisible = false;
			clearTimeout(thanksTimer);
		}
	}

	function startEditing() {
		isEditing = true;
		editedContent = message.content;
	}

	function cancelEditing() {
		isEditing = false;
	}

	function saveEdit() {
		isEditing = false;
		chatStore.editMessage(message.id, editedContent);
	}

	function saveReflection() {
		void memoryStore.saveSuggestion({
			type: 'reflection',
			title: `MOONDAY reflection — ${new Date(message.createdAt).toLocaleDateString()}`,
			content: message.content,
			importance: 6,
			confidence: 0.8,
			sourceConversationId: chatStore.activeId || undefined,
			sourceMessageId: message.persisted ? message.id : undefined
		});
	}

	// Format time helper
	const formattedTime = $derived.by(() => {
		try {
			return new Date(message.createdAt).toLocaleTimeString([], {
				hour: '2-digit',
				minute: '2-digit'
			});
		} catch {
			return '';
		}
	});

	// The start-event emotion is a read of the *user's* message, so the tag sits on
	// that message. Shown as hedged copy only; neutral (or anything unrecognised)
	// shows nothing. The reply keeps the same label for its bubble moon only.
	const emotionTag = $derived.by(() => {
		if (
			message.role !== 'user' ||
			!isEmotionLabel(message.emotionLabel) ||
			message.emotionLabel === 'neutral'
		)
			return null;
		const copy = emotionTagCopy(message.emotionLabel);
		if (!copy) return null;
		return { label: message.emotionLabel, copy, hex: emotionHex(message.emotionLabel) };
	});

	// Crisis support card under a flagged user message (session-only flag). An
	// explicit response-language preference wins over the server's detection.
	const supportCard = $derived.by(() => {
		if (message.role !== 'user' || !message.safety) return null;
		const preferred = settingsStore.responseLanguage;
		return {
			category: message.safety.category,
			language: preferred === 'en' || preferred === 'id' ? preferred : message.safety.language
		};
	});

	// True only for the reply currently being streamed into.
	const isStreamingThis = $derived(isLastAssistant && chatStore.isStreaming);

	// Parse Markdown content for assistant replies.
	// Skipped while tokens are still arriving: re-parsing the whole reply on every
	// update is quadratic, and {@html} rebuilds the bubble's DOM each time, which
	// also breaks any text the reader is trying to select mid-reply.
	const parsedContent = $derived.by(() => {
		if (message.role === 'assistant' && !isStreamingThis) {
			try {
				return renderSafeMarkdown(message.content);
			} catch {
				return message.content;
			}
		}
		return message.content;
	});
</script>

{#if message.role === 'system'}
	<div transition:fade={{ duration: 150 }} class="my-3 flex justify-center">
		<span class="rounded-full bg-soft-dark-blue/55 px-3 py-1.5 text-xs text-slate-gray">
			{message.content}
		</span>
	</div>
{:else}
	<div
		transition:fade={{ duration: 200 }}
		class="chat-message-row my-5 flex w-full {message.role === 'user'
			? 'justify-end'
			: 'justify-start'}"
	>
		<div
			class="flex w-full items-start gap-3 {message.role === 'user'
				? 'max-w-[85%] flex-row-reverse md:max-w-[72%]'
				: 'max-w-[92%] md:max-w-[78%] xl:max-w-[72%]'}"
		>
			{#if message.role === 'assistant'}
				<div class="mt-5 h-8 w-8 shrink-0">
					<AvatarMoonStatic
						affect={{
							label: message.emotionLabel ?? 'neutral',
							confidence: message.emotionConfidence ?? UNKNOWN_CONFIDENCE
						}}
					/>
				</div>
			{/if}

			<div class="flex min-w-0 flex-1 flex-col gap-1.5">
				<div
					class="flex items-center gap-2 px-1 text-xs text-slate-gray {message.role === 'user'
						? 'justify-end'
						: 'justify-start'}"
				>
					<span
						class="font-medium {message.role === 'user'
							? 'text-pale-silver'
							: 'text-moon-amber/90'}"
					>
						{message.role === 'user' ? 'You' : characterName}
					</span>
					<span aria-hidden="true">·</span>
					<time>{formattedTime}</time>
				</div>

				{#if message.role === 'assistant' && message.status}
					<div
						class="flex items-center gap-2 px-1 text-xs font-medium text-cyan-glow"
						aria-live="polite"
					>
						<span class="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-glow"></span>
						<span>{message.status.replace(/^[\p{Extended_Pictographic}\s]+/u, '')}</span>
					</div>
				{/if}

				<div
					class="rounded-3xl px-5 py-4 text-base leading-[1.65] transition-all duration-300 {message.role ===
					'user'
						? 'bubble-user rounded-tr-lg border border-violet-glow/25 text-soft-white font-semibold'
						: 'bubble-assistant rounded-tl-lg border border-cyan-glow/10 border-l-[3px] border-l-moon-amber/60 text-soft-white'} {isLastAssistant &&
					(chatStore.isThinking || chatStore.isStreaming)
						? 'opacity-80'
						: ''}"
				>
					{#if message.role === 'assistant'}
						<div class="markdown-content">
							{#if isStreamingThis}
								<p class="whitespace-pre-wrap">{message.content}</p>
							{:else}
								<!-- eslint-disable-next-line svelte/no-at-html-tags -->
								{@html parsedContent}
							{/if}
						</div>
					{:else if isEditing}
						<div class="flex min-w-[200px] flex-col gap-3 md:min-w-[300px]">
							<textarea
								bind:value={editedContent}
								class="w-full resize-y rounded-xl border border-cyan-glow/15 bg-deep-navy/70 p-2 text-base text-soft-white"
								rows="3"
								aria-label="Edit message"></textarea>
							<div class="flex justify-end gap-2 text-xs">
								<button onclick={cancelEditing} class="rounded-lg px-3 py-1.5 text-deep-navy">
									Cancel
								</button>
								<button
									onclick={saveEdit}
									disabled={!editedContent.trim()}
									class="rounded-lg bg-deep-navy px-3 py-1.5 font-medium text-violet-glow disabled:opacity-50"
								>
									Save
								</button>
							</div>
						</div>
					{:else}
						<p class="whitespace-pre-wrap">{message.content}</p>
						{#if emotionTag}
							<div class="mt-2.5 flex justify-end">
								<span
									class="emotion-tag inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
									style:--emotion={emotionTag.hex}
									title="MOONDAY's read of your message, not a diagnosis"
								>
									<MoodIcon name={emotionTag.label} size={14} color={emotionTag.hex} />
									{emotionTag.copy}
								</span>
							</div>
						{/if}
					{/if}
				</div>

				{#if message.role === 'user' && message.sharedContext?.length}
					<div
						class="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 px-1 text-xs text-slate-gray"
						role="note"
						aria-label="Shared context"
					>
						<ul class="flex min-w-0 flex-wrap justify-end gap-1.5">
							{#each message.sharedContext as item, index (index)}
								<li
									class="inline-flex max-w-[14rem] items-center gap-1 rounded-full border border-slate-gray/15 px-2 py-0.5 text-pale-silver"
								>
									{#if item.kind === 'image'}
										<ImageIcon size={12} class="shrink-0" aria-hidden="true" />
									{:else if item.kind === 'video'}
										<Film size={12} class="shrink-0" aria-hidden="true" />
									{:else}
										<LinkIcon size={12} class="shrink-0" aria-hidden="true" />
									{/if}
									<span class="sr-only"
										>{item.kind === 'link'
											? 'Link'
											: item.kind === 'video'
												? 'Video'
												: 'Image'}:</span
									>
									<span class="truncate">{item.label}</span>
								</li>
							{/each}
						</ul>
						<span>{SHARED_CONTEXT_NOTE}</span>
						<button
							type="button"
							onclick={() => chatStore.hideSharedContext(message.id)}
							class="message-action min-h-11 md:min-h-7"
							aria-label="Hide shared context note">Hide</button
						>
					</div>
				{/if}

				{#if supportCard}
					<SupportCard
						category={supportCard.category}
						language={supportCard.language}
						emergencyNumber={settingsStore.localEmergencyNumber || null}
					/>
				{/if}

				{#if message.role === 'assistant' && message.interrupted && !chatStore.isStreaming && !chatStore.isThinking}
					<div class="flex flex-wrap items-center gap-2 px-1 text-xs">
						<span
							class="rounded-full border border-moon-amber/30 bg-moon-amber/10 px-2 py-0.5 font-medium text-moon-amber"
						>
							Interrupted
						</span>
						{#if isLastAssistant}
							<button
								type="button"
								onclick={() => chatStore.retryInterrupted(message.id)}
								disabled={chatStore.isRerolling}
								class="message-action min-h-11 md:min-h-8"
								aria-label="Retry this interrupted reply"
							>
								<RefreshCw size={15} aria-hidden="true" />
								<span>Retry</span>
							</button>
						{/if}
					</div>
				{/if}

				{#if message.role === 'assistant' && isLastAssistant && message.content}
					<div class="mt-1 flex flex-wrap items-center gap-1.5 px-1">
						<button
							type="button"
							onclick={() => chatStore.rerollLastMessage()}
							disabled={chatStore.isStreaming || chatStore.isThinking || chatStore.isRerolling}
							class="message-action hidden md:inline-flex"
							title="Generate another response"
						>
							<RefreshCw
								size={15}
								class={chatStore.isRerolling ? 'animate-spin' : ''}
								aria-hidden="true"
							/>
							<span>{chatStore.isRerolling ? 'Regenerating…' : 'Regenerate'}</span>
						</button>
						<button
							type="button"
							onclick={saveReflection}
							class="message-action hidden md:inline-flex"
						>
							<Bookmark size={15} aria-hidden="true" />
							<span>Save</span>
						</button>
						{#if message.persisted && !message.feedbackType}
							<button
								type="button"
								onclick={() => submitFeedback('helpful')}
								class="message-action hidden md:inline-flex"
							>
								<ThumbsUp size={15} aria-hidden="true" />
								<span>Helpful</span>
							</button>
						{/if}

						<div class="hidden md:contents">
							<Popover bind:open={adjustMenuOpen} placement="bottom-start">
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
										class="message-action"
									>
										<SlidersHorizontal size={15} aria-hidden="true" />
										<span>Adjust response</span>
										<ChevronDown size={13} aria-hidden="true" />
									</button>
								{/snippet}
								<div class="message-menu" role="menu" aria-label="Adjust response">
									{#each responseAdjustments as action (action[0])}
										<button
											type="button"
											role="menuitem"
											onclick={() => {
												adjustMenuOpen = false;
												chatStore.sendMessage(action[1]);
											}}
											disabled={chatStore.isThinking || chatStore.isStreaming}
										>
											{action[0]}
										</button>
									{/each}
								</div>
							</Popover>
						</div>

						<Popover bind:open={moreMenuOpen} placement="bottom-end">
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
									class="icon-button h-11 w-11 text-slate-gray md:h-8 md:w-8"
									title="More response actions"
									aria-label="More response actions"
								>
									<MoreHorizontal size={17} aria-hidden="true" />
								</button>
							{/snippet}
							<div class="message-menu" role="menu" aria-label="More response actions">
								<!-- Mobile: the inline actions collapse into this menu. -->
								<button
									type="button"
									role="menuitem"
									class="md:hidden"
									onclick={() => {
										moreMenuOpen = false;
										chatStore.rerollLastMessage();
									}}
									disabled={chatStore.isStreaming || chatStore.isThinking || chatStore.isRerolling}
								>
									<RefreshCw size={15} aria-hidden="true" />
									Regenerate
								</button>
								<button
									type="button"
									role="menuitem"
									class="md:hidden"
									onclick={() => {
										moreMenuOpen = false;
										saveReflection();
									}}
								>
									<Bookmark size={15} aria-hidden="true" />
									Save
								</button>
								{#if message.persisted && !message.feedbackType}
									<button
										type="button"
										role="menuitem"
										class="md:hidden"
										onclick={() => {
											moreMenuOpen = false;
											submitFeedback('helpful');
										}}
									>
										<ThumbsUp size={15} aria-hidden="true" />
										Helpful
									</button>
								{/if}
								<button
									type="button"
									role="menuitem"
									class="md:hidden"
									aria-expanded={moreAdjustOpen}
									onclick={() => (moreAdjustOpen = !moreAdjustOpen)}
								>
									<SlidersHorizontal size={15} aria-hidden="true" />
									Adjust response
									<ChevronDown
										size={13}
										class="ml-auto transition-transform {moreAdjustOpen ? 'rotate-180' : ''}"
										aria-hidden="true"
									/>
								</button>
								{#if moreAdjustOpen}
									{#each responseAdjustments as action (action[0])}
										<button
											type="button"
											role="menuitem"
											class="pl-8 md:hidden"
											onclick={() => {
												moreMenuOpen = false;
												chatStore.sendMessage(action[1]);
											}}
											disabled={chatStore.isThinking || chatStore.isStreaming}
										>
											{action[0]}
										</button>
									{/each}
								{/if}
								<button
									type="button"
									role="menuitem"
									onclick={() =>
										voiceStore.isSpeaking || voiceStore.isPreparingSpeech
											? voiceStore.stopSpeaking()
											: voiceStore.speak(message.content)}
								>
									{#if voiceStore.isSpeaking || voiceStore.isPreparingSpeech}
										<VolumeX size={15} aria-hidden="true" />
										Stop speaking
									{:else}
										<Volume2 size={15} aria-hidden="true" />
										Speak response
									{/if}
								</button>
								<button
									type="button"
									role="menuitem"
									onclick={() => chatStore.branchConversation(message.id)}
								>
									<GitBranch size={15} aria-hidden="true" />
									Branch here
								</button>
								{#if message.persisted && message.feedbackType}
									<!-- Mobile mirror of the rated line's Change / Clear. -->
									<button
										type="button"
										role="menuitem"
										class="md:hidden"
										onclick={() => {
											feedbackOpen = true;
											moreMenuOpen = false;
										}}
									>
										<Pencil size={15} aria-hidden="true" />
										Change rating
									</button>
									<button
										type="button"
										role="menuitem"
										class="md:hidden"
										disabled={isClearingFeedback}
										onclick={() => {
											moreMenuOpen = false;
											void clearFeedback();
										}}
									>
										<X size={15} aria-hidden="true" />
										Clear rating
									</button>
								{:else if message.persisted}
									<button
										type="button"
										role="menuitem"
										onclick={() => {
											feedbackOpen = !feedbackOpen;
											moreMenuOpen = false;
										}}
									>
										<ThumbsDown size={15} aria-hidden="true" />
										Needs work
									</button>
								{/if}
							</div>
						</Popover>
					</div>
				{/if}

				{#if message.role === 'assistant' && message.persisted}
					<span class="sr-only" aria-live="polite">
						{thanksVisible && ratedLabel ? `Thanks — rated ${ratedLabel}.` : ''}
					</span>
				{/if}

				{#if message.role === 'assistant' && message.persisted && ratedLabel}
					<div class="flex flex-wrap items-center gap-1.5 px-1 text-xs">
						<span class="pr-1 text-cyan-glow">
							{#if thanksVisible}Thanks —
							{/if}You rated this: {ratedLabel}
						</span>
						<!-- The last reply has these in its "More response actions" menu on mobile. -->
						<button
							type="button"
							onclick={() => (feedbackOpen = !feedbackOpen)}
							aria-expanded={feedbackOpen}
							class="message-action min-h-11 md:min-h-8 {isLastAssistant
								? 'hidden md:inline-flex'
								: ''}"
							aria-label="Change your rating"
						>
							<Pencil size={13} aria-hidden="true" />
							<span>Change</span>
						</button>
						<button
							type="button"
							onclick={clearFeedback}
							disabled={isClearingFeedback}
							class="message-action min-h-11 md:min-h-8 {isLastAssistant
								? 'hidden md:inline-flex'
								: ''}"
							aria-label="Clear your rating"
						>
							<X size={13} aria-hidden="true" />
							<span>{isClearingFeedback ? 'Clearing…' : 'Clear'}</span>
						</button>
					</div>
				{/if}

				{#if message.role === 'assistant' && feedbackOpen && message.persisted}
					<div class="mt-2 flex flex-wrap gap-2 px-1" role="group" aria-label="Response feedback">
						{#each feedbackOptions as type (type)}
							<button
								type="button"
								onclick={() => submitFeedback(type)}
								aria-pressed={message.feedbackType === type}
								class="message-action min-h-11 md:min-h-8 {type === 'helpful'
									? 'text-cyan-glow'
									: 'text-soft-red'} {message.feedbackType === type
									? 'border-cyan-glow/50 bg-cyan-glow/10'
									: ''}"
							>
								{RESPONSE_FEEDBACK_LABELS[type]}
							</button>
						{/each}
					</div>
				{/if}

				{#if message.role === 'user' && message.persisted && !isEditing && !chatStore.isStreaming && !chatStore.isThinking}
					<div class="flex justify-end px-1">
						<button
							type="button"
							onclick={startEditing}
							class="icon-button h-11 w-11 text-slate-gray md:h-8 md:w-8"
							title="Edit message"
							aria-label="Edit message"
						>
							<Pencil size={15} aria-hidden="true" />
						</button>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.chat-message-row {
		content-visibility: auto;
		contain: layout paint style;
		contain-intrinsic-size: auto 160px;
	}

	/* Declare Tailwind's layer order here too: in dev this sheet can be injected before
	   layout.css, and a first-seen `@layer components` would then rank below preflight. */
	@layer properties, theme, base, components, utilities;

	@layer components {
		:global(.message-action) {
			display: inline-flex;
			min-height: 2rem;
			align-items: center;
			gap: 0.375rem;
			border: 1px solid var(--color-border-subtle);
			border-radius: 0.625rem;
			padding: 0.35rem 0.625rem;
			color: var(--color-pale-silver);
			font-size: var(--text-xs);
			font-weight: 600;
			transition:
				border-color 160ms ease,
				background-color 160ms ease,
				color 160ms ease;
		}

		:global(.message-action:hover) {
			border-color: color-mix(in srgb, var(--color-glow-cyan) 35%, transparent);
			background: color-mix(in srgb, var(--color-glow-cyan) 8%, transparent);
			color: var(--color-soft-white);
		}

		:global(.message-action:disabled) {
			cursor: not-allowed;
			opacity: 0.5;
		}

		.message-menu {
			display: grid;
			min-width: 11rem;
			gap: 0.125rem;
			border: 1px solid var(--color-border-subtle);
			border-radius: 0.875rem;
			background: var(--color-surface-raised);
			padding: 0.375rem;
			box-shadow: 0 16px 40px var(--color-shadow);
		}

		.message-menu button {
			display: flex;
			align-items: center;
			gap: 0.5rem;
			border-radius: 0.625rem;
			padding: 0.55rem 0.625rem;
			color: var(--color-pale-silver);
			font-size: var(--text-xs);
			text-align: left;
		}

		.message-menu button:hover {
			background: color-mix(in srgb, var(--color-soft-white) 6%, transparent);
			color: var(--color-soft-white);
		}

		@media (max-width: 767px) {
			.message-menu button {
				min-height: 2.75rem;
			}
		}

		.message-menu button:disabled {
			cursor: not-allowed;
			opacity: 0.5;
		}

		.emotion-tag {
			border-color: color-mix(in srgb, var(--emotion) 35%, transparent);
			background: color-mix(in srgb, var(--emotion) 8%, transparent);
			color: color-mix(in srgb, var(--emotion) 80%, var(--color-soft-white));
		}

		:global(html[data-theme='light']) .emotion-tag {
			background: color-mix(in srgb, var(--emotion) 20%, var(--color-surface-raised));
			/* 40 %, not the dark theme's 80 %: pastel emotion hues need most of the dark
			   text colour to reach 4.5:1 on the pale chip (hopeful/happy/neutral). */
			color: color-mix(in srgb, var(--emotion) 40%, var(--color-soft-white));
			border-color: color-mix(in srgb, var(--emotion) 45%, transparent);
		}

		.bubble-user {
			background: linear-gradient(
				135deg,
				color-mix(in srgb, var(--color-glow-violet) 30%, var(--color-surface-raised)),
				color-mix(in srgb, var(--color-glow-cyan) 25%, var(--color-surface-raised))
			);
			box-shadow: 0 12px 34px color-mix(in srgb, var(--color-shadow) 60%, transparent);
		}

		.bubble-assistant {
			background: linear-gradient(145deg, var(--color-surface-raised), var(--color-surface-sunken));
			box-shadow:
				inset 0 1px 0 color-mix(in srgb, var(--color-moon-amber) 8%, transparent),
				inset 14px 0 28px -20px color-mix(in srgb, var(--color-moon-amber) 28%, transparent),
				0 14px 36px color-mix(in srgb, var(--color-shadow) 65%, transparent);
		}
	}

	:global(.markdown-content p) {
		margin-bottom: 0.75rem;
	}
	:global(.markdown-content p:last-child) {
		margin-bottom: 0;
	}
	:global(.markdown-content ul) {
		list-style-type: disc;
		padding-left: 1.25rem;
		margin-bottom: 0.5rem;
	}
	:global(.markdown-content ol) {
		list-style-type: decimal;
		padding-left: 1.25rem;
		margin-bottom: 0.5rem;
	}
	:global(.markdown-content li) {
		margin-bottom: 0.3rem;
	}
	:global(.markdown-content code) {
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		background-color: color-mix(in srgb, var(--color-soft-white) 12%, transparent);
		color: var(--color-cyan-glow);
		padding: 0.125rem 0.25rem;
		border-radius: 0.25rem;
		font-size: 0.875em;
	}
	:global(.markdown-content pre) {
		background-color: color-mix(in srgb, var(--color-surface-sunken) 70%, transparent);
		padding: 0.5rem 0.75rem;
		border-radius: 0.375rem;
		overflow-x: auto;
		margin-top: 0.375rem;
		margin-bottom: 0.5rem;
		border: 1px solid var(--color-border-subtle);
	}
	:global(.markdown-content pre code) {
		background-color: transparent;
		padding: 0;
		color: inherit;
		font-size: 0.825rem;
	}
	:global(.markdown-content strong) {
		font-weight: 600;
		color: var(--color-soft-white);
	}
	:global(.markdown-content em) {
		font-style: italic;
	}
</style>

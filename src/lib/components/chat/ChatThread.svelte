<script lang="ts">
	import { tick } from 'svelte';
	import { chatStore, type ChatMessage, type Conversation } from '$lib/stores/chat.svelte';
	import ChatBubble from '$lib/components/ChatBubble.svelte';
	import { replyAnnouncement, shouldAnnounce } from '$lib/chat/announce';

	let {
		activeConv,
		messages,
		activeCompanionName,
		awaitingFirstToken,
		emptyAssistantShellId,
		hasConversationMessages,
		lastAssistantId,
		showStarterPrompts,
		showDailyContinuity,
		dailyContinuity,
		starterPrompts,
		onSend,
		onOpenCoViewer,
		onDismissDailyPrompt,
		onLoadEarlier,
		scrollContainer = $bindable(null),
		threadContent = $bindable(null),
		onscroll
	}: {
		activeConv: Conversation | null | undefined;
		messages: ChatMessage[];
		activeCompanionName: string;
		awaitingFirstToken: boolean;
		emptyAssistantShellId: string | null;
		hasConversationMessages: boolean;
		lastAssistantId: string | undefined;
		showStarterPrompts: boolean;
		showDailyContinuity: boolean;
		dailyContinuity: { prompt: string } | null;
		starterPrompts: string[];
		onSend: (text: string) => void;
		onOpenCoViewer: () => void;
		onDismissDailyPrompt: () => void;
		onLoadEarlier: () => void;
		scrollContainer?: HTMLDivElement | null;
		threadContent?: HTMLDivElement | null;
		onscroll: () => void;
	} = $props();

	// Screen-reader announcement of a finished reply. Only fires when streaming
	// falls to false (never per token); clearing first lets identical replies re-announce.
	let announcement = $state('');
	let wasStreaming = false;
	$effect(() => {
		const streaming = chatStore.isStreaming;
		const last = messages[messages.length - 1];
		const announce = shouldAnnounce(wasStreaming, streaming, last);
		wasStreaming = streaming;
		if (!announce || !last) return;
		const text = replyAnnouncement(activeCompanionName, last.content);
		announcement = '';
		void tick().then(() => {
			announcement = text;
		});
	});
</script>

<div class="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</div>
<div
	bind:this={scrollContainer}
	{onscroll}
	class="min-h-0 flex-1 scroll-pt-2 overflow-y-auto overscroll-contain px-1 pt-2"
>
	<div bind:this={threadContent}>
		{#if activeConv && chatStore.hasOlderMessages[activeConv.id]}
			<div class="flex justify-center py-3">
				<button
					type="button"
					onclick={onLoadEarlier}
					disabled={chatStore.loadingOlderConversationId === activeConv.id ||
						chatStore.isStreaming ||
						chatStore.isThinking}
					class="rounded-full border border-cyan-glow/15 bg-deep-navy/50 px-4 py-2 text-xs font-semibold text-pale-silver transition-colors hover:border-cyan-glow/40 hover:text-soft-white disabled:cursor-wait disabled:opacity-60"
				>
					{chatStore.loadingOlderConversationId === activeConv.id
						? 'Loading earlier messages…'
						: 'Load earlier messages'}
				</button>
			</div>
		{/if}
		{#if showDailyContinuity}
			<div class="dark-section mx-auto mb-4 max-w-lg rounded-2xl p-4 text-center">
				<p class="text-xs font-semibold text-pale-silver">A new day, a gentle choice</p>
				<p class="mt-1 text-xs text-slate-gray">
					{dailyContinuity?.prompt}
				</p>
				<div class="mt-3 flex flex-wrap justify-center gap-2 text-xs">
					<button
						type="button"
						onclick={() => onSend(dailyContinuity?.prompt || 'Let’s continue where we left off.')}
						class="rounded-lg border border-slate-gray/15 px-2.5 py-1.5 text-pale-silver hover:border-cyan-glow/50"
						>Continue</button
					>
					<button
						type="button"
						onclick={() => onSend('Help me reflect on yesterday before I begin today.')}
						class="rounded-lg border border-slate-gray/15 px-2.5 py-1.5 text-pale-silver hover:border-cyan-glow/50"
						>Reflect</button
					>
					<button
						type="button"
						onclick={onDismissDailyPrompt}
						class="rounded-lg px-2.5 py-1.5 text-slate-gray hover:text-pale-silver"
						>Start fresh</button
					>
				</div>
			</div>
		{/if}
		{#if !hasConversationMessages && !awaitingFirstToken}
			<div class="mx-auto max-w-lg px-4 pt-8 pb-2 text-center select-none">
				<p class="font-display text-lg font-semibold text-soft-white">
					Hi, I’m {activeCompanionName}. What’s on your mind?
				</p>
				<p class="mt-1 text-sm text-slate-gray">
					Start anywhere. Messy thoughts are fully supported.
				</p>
			</div>
		{/if}
		{#each messages as msg (msg.id)}
			{#if msg.role !== 'system' && msg.id !== emptyAssistantShellId}
				<ChatBubble
					message={msg}
					characterName={activeCompanionName}
					isLastAssistant={msg.id === lastAssistantId}
				/>
			{/if}
		{/each}

		{#if showStarterPrompts}
			<div class="max-w-lg mx-auto w-full px-2 pb-6 pt-3 text-center">
				<p class="font-display text-sm font-semibold text-pale-silver">Need an opening line?</p>
				<p class="mt-1 text-xs text-slate-gray">Borrow one. I won’t tell.</p>
				<div class="grid gap-2 mt-4 text-left">
					{#each starterPrompts as prompt (prompt)}
						<button
							type="button"
							onclick={() => onSend(prompt)}
							class="dark-section w-full cursor-pointer rounded-2xl px-4 py-3 text-sm text-pale-silver transition-colors hover:border-cyan-glow/35 hover:bg-cyan-glow/8"
						>
							{prompt}
						</button>
					{/each}
					<button
						type="button"
						onclick={onOpenCoViewer}
						class="w-full cursor-pointer rounded-2xl border border-violet-glow/25 bg-violet-glow/8 px-4 py-3 text-sm text-pale-silver transition-colors hover:bg-violet-glow/15"
						>Bring me some internet drama</button
					>
				</div>
			</div>
		{/if}

		<!-- Thinking Bubbles -->
		{#if awaitingFirstToken}
			<div class="my-4 flex w-full animate-pulse justify-start" aria-live="polite">
				<div class="max-w-[70%] flex flex-col gap-1">
					<div class="px-1 text-xs text-slate-gray select-none">
						<span class="font-medium text-moon-amber/90">{activeCompanionName}</span>
						<span>is thinking...</span>
					</div>
					<div
						class="dark-section flex items-center gap-1 rounded-2xl rounded-tl-none px-4 py-3 text-sm text-slate-gray"
					>
						<span class="w-2 h-2 rounded-full bg-slate-gray/40 animate-bounce"></span>
						<span
							class="w-2 h-2 rounded-full bg-slate-gray/40 animate-bounce"
							style="animation-delay: 0.15s"
						></span>
						<span
							class="w-2 h-2 rounded-full bg-slate-gray/40 animate-bounce"
							style="animation-delay: 0.3s"
						></span>
					</div>
				</div>
			</div>
		{/if}
	</div>
</div>

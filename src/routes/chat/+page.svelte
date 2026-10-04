<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { resolveRoute } from '$app/paths';
	import { chatStore } from '$lib/stores/chat.svelte';
	import { characterStore } from '$lib/stores/character.svelte';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import { memoryStore } from '$lib/stores/memory.svelte';
	import { voiceStore } from '$lib/stores/voice.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import ChatBubble from '$lib/components/ChatBubble.svelte';
	import ChatInput from '$lib/components/ChatInput.svelte';
	import ProviderSelector from '$lib/components/ProviderSelector.svelte';
	import CoViewerComposer from '$lib/components/CoViewerComposer.svelte';
	import type { CoViewerMode } from '$lib/types/co-viewer';
	import type { ImageAttachment, UrlContext, VideoAttachment } from '$lib/types/multimodal';
	import MultimodalContextComposer from '$lib/components/MultimodalContextComposer.svelte';
	import ConversationHistory from '$lib/components/ConversationHistory.svelte';
	import AvatarMoon from '$lib/components/AvatarMoon.svelte';
	import Dialog from '$lib/components/Dialog.svelte';
	import BreatheWithMe from '$lib/components/BreatheWithMe.svelte';
	import {
		BookOpenText,
		History,
		PanelLeftClose,
		Settings2,
		Volume2,
		VolumeX,
		Wind,
		X
	} from 'lucide-svelte';

	let scrollContainer = $state<HTMLDivElement | null>(null);
	let threadContent = $state<HTMLDivElement | null>(null);
	let drawerOpen = $state(false);
	let historyPanelOpen = $state(true);
	let clearChatDialogOpen = $state(false);
	let dailyPromptDismissed = $state(false);
	let dailyContinuity = $state<{
		source: 'mood' | 'goal' | 'conversation' | 'check_in';
		prompt: string;
	} | null>(null);
	let doNotRememberNextMessage = $state(false);
	let coViewerOpen = $state(false);
	let multimodalOpen = $state(false);
	let breatheOpen = $state(false);

	let activeConv = $derived(chatStore.activeConversation);

	// Live moons take their persona from the active conversation (cleared on leave).
	$effect(() => {
		uiStore.setPersonaId(activeConv?.activeCharacterId ?? null);
	});
	onDestroy(() => uiStore.setPersonaId(null));
	let messages = $derived(chatStore.activeMessages);
	let lastAssistantId = $derived(
		[...messages].reverse().find((message) => message.role === 'assistant')?.id
	);
	let isThinkingOrStreaming = $derived(chatStore.isThinking || chatStore.isStreaming);
	let lastMessage = $derived(messages[messages.length - 1]);
	// `isThinking` flips off as soon as the stream opens, before any token arrives. Keep
	// the typing bubble up until the reply has content (or a status line) to show.
	let emptyAssistantShellId = $derived(
		chatStore.isStreaming &&
			lastMessage?.role === 'assistant' &&
			!lastMessage.content &&
			!lastMessage.status
			? lastMessage.id
			: null
	);
	let awaitingFirstToken = $derived(chatStore.isThinking || emptyAssistantShellId !== null);
	let hasConversationMessages = $derived(messages.some((message) => message.role !== 'system'));
	let showStarterPrompts = $derived(
		!chatStore.isThinking &&
			!chatStore.isStreaming &&
			!messages.some((message) => message.role === 'user')
	);
	let showDailyContinuity = $derived(
		!dailyPromptDismissed &&
			settingsStore.proactiveCheckInsEnabled &&
			dailyContinuity !== null &&
			(settingsStore.proactiveCheckInFrequency !== 'weekdays' ||
				![0, 6].includes(new Date().getDay())) &&
			isPreferredContinuityTime()
	);

	const starterPrompts = [
		'Unload what is on my mind.',
		'Help me plan one small next step.',
		'Help me reflect on today.',
		'I just want you to listen.'
	];

	function isPreferredContinuityTime() {
		const hour = new Date().getHours();
		if (settingsStore.proactiveCheckInTime === 'morning') return hour < 12;
		if (settingsStore.proactiveCheckInTime === 'afternoon') return hour >= 12 && hour < 17;
		return hour >= 17;
	}

	// How close to the bottom still counts as "following along".
	const STICK_TO_BOTTOM_PX = 80;

	// Deliberately not $state: this is read inside the scroll effect below, and
	// making it reactive would re-run that effect every time the reader scrolls.
	let stickToBottom = true;
	// Hydrated history can arrive after the first paint. An initial smooth scroll
	// races the visual layout/font settling and can leave the capture (or a user)
	// partway through the history. Pin the first populated view immediately; later
	// messages retain the gentler smooth behavior.
	let hasCompletedInitialScroll = false;
	let scrollFrame: number | null = null;

	function isNearBottom() {
		if (!scrollContainer) return true;
		return (
			scrollContainer.scrollHeight - scrollContainer.scrollTop - scrollContainer.clientHeight <
			STICK_TO_BOTTOM_PX
		);
	}

	function handleMessagesScroll() {
		if (scrollFrame !== null) return;
		scrollFrame = requestAnimationFrame(() => {
			scrollFrame = null;
			stickToBottom = isNearBottom();
		});
	}

	async function loadEarlierMessages() {
		if (!scrollContainer || !chatStore.activeId) return;
		const conversationId = chatStore.activeId;
		const previousHeight = scrollContainer.scrollHeight;
		const previousTop = scrollContainer.scrollTop;
		const loaded = await chatStore.loadOlderMessages(conversationId);
		if (!loaded || chatStore.activeId !== conversationId) return;

		await tick();
		if (scrollContainer) {
			scrollContainer.scrollTop = previousTop + (scrollContainer.scrollHeight - previousHeight);
			stickToBottom = false;
		}
	}

	// Auto-scroll to bottom of chat
	async function scrollToBottom(behavior: 'auto' | 'smooth' = 'smooth') {
		await tick();
		if (scrollContainer) {
			// The JS `behavior` option overrides the CSS scroll-behavior that the
			// reduced-motion block resets, so honour the preference explicitly.
			const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
			const pinToBottom = () => {
				if (!scrollContainer) return;
				if (behavior === 'auto' || reduceMotion) {
					// Directly assigning scrollTop is deterministic even when a late
					// child render changes scrollHeight between layout passes.
					scrollContainer.scrollTop = scrollContainer.scrollHeight;
				} else {
					scrollContainer.scrollTo({
						top: scrollContainer.scrollHeight,
						behavior: 'smooth'
					});
				}
				stickToBottom = true;
			};

			pinToBottom();
			if (behavior === 'auto' || reduceMotion) {
				// Hydration, Markdown parsing, and webfont layout can settle in
				// separate frames. Re-pin once more after the next layout pass.
				await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
				pinToBottom();
			}
		}
	}

	// Trigger scrolling when messages change or content of last message updates, or AI is thinking/streaming
	$effect(() => {
		const lastContent = messages[messages.length - 1]?.content;
		if (messages.length > 0 || chatStore.isThinking || chatStore.isStreaming || lastContent) {
			// Never yank someone back who has scrolled up to re-read an earlier reply.
			if (!stickToBottom) return;
			// Instant while streaming: starting a fresh smooth animation on every frame
			// makes each one interrupt the last, which is what reads as scroll jank.
			const behavior = chatStore.isStreaming || !hasCompletedInitialScroll ? 'auto' : 'smooth';
			hasCompletedInitialScroll = true;
			scrollToBottom(behavior);
		}
	});

	// Message rows use `content-visibility: auto` with a 160px size estimate, so the
	// first pin to the bottom is computed against estimated heights. When the rows
	// actually render they grow and the thread is left partway, with the top message
	// cut off under the header. Re-pin whenever the content resizes while the reader
	// is still following along (also covers late Markdown, fonts and images).
	$effect(() => {
		if (!threadContent || typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(() => {
			if (stickToBottom && scrollContainer) {
				scrollContainer.scrollTop = scrollContainer.scrollHeight;
			}
		});
		observer.observe(threadContent);
		return () => observer.disconnect();
	});

	// Webfonts land after the first paint and change line metrics, so the list can
	// grow past the position the initial auto-scroll aimed at. Re-pin once they are
	// applied, otherwise a slow font load leaves the newest message short of the bottom.
	$effect(() => {
		document.fonts?.ready.then(() => scrollToBottom('auto'));
	});

	// Speak only a completed assistant response. Streaming first adds an empty shell, so counting
	// messages would otherwise attempt synthesis before any text has arrived.
	let voiceConversationId = $state<string | null>(null);
	let lastSpokenAssistantId = $state<string | null>(null);
	$effect(() => {
		const latestAssistant = [...messages].reverse().find((message) => message.role === 'assistant');

		// Establish a baseline after server hydration or conversation switching. Old history must not
		// suddenly be read aloud when the user opens a chat.
		if (voiceConversationId !== activeConv?.id) {
			voiceConversationId = activeConv?.id || null;
			lastSpokenAssistantId = latestAssistant?.id || null;
			return;
		}

		if (
			latestAssistant?.persisted &&
			latestAssistant.content.trim() &&
			latestAssistant.id !== lastSpokenAssistantId &&
			!chatStore.isThinking &&
			!chatStore.isStreaming &&
			settingsStore.voiceOutputEnabled
		) {
			lastSpokenAssistantId = latestAssistant.id;
			voiceStore.speak(latestAssistant.content);
		}
	});

	onMount(() => {
		scrollToBottom('auto');
		if (settingsStore.proactiveCheckInsEnabled && isPreferredContinuityTime()) {
			void fetch('/api/daily-continuity')
				.then((response) => (response.ok ? response.json() : null))
				.then((data) => {
					dailyContinuity = data?.continuity || null;
				})
				.catch(() => {
					dailyContinuity = null;
				});
		}
	});

	onDestroy(() => {
		if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
		// Stop any speech synthesis when leaving chat
		voiceStore.stopSpeaking();
	});

	async function handleSend(text: string) {
		// Sending is an explicit request to see what comes back, so re-pin even if
		// the reader had scrolled up while composing.
		stickToBottom = true;
		voiceStore.stopSpeaking(); // Stop speaking user's current speech if they type/send new message
		const doNotRemember = doNotRememberNextMessage;
		doNotRememberNextMessage = false;
		await chatStore.sendMessage(text, { doNotRemember });
	}

	async function handleCoViewerSubmit(content: string, mode: CoViewerMode) {
		coViewerOpen = false;
		const modeLabel = mode.replaceAll('_', ' ');
		await chatStore.sendMessage(
			`I brought something I saw online. Please ${modeLabel} on it:\n\n${content}`,
			{
				doNotRemember: true,
				coViewerMode: mode
			}
		);
	}

	async function handleMultimodalContext(context: {
		images: ImageAttachment[];
		videos: VideoAttachment[];
		urlContext?: UrlContext;
	}) {
		multimodalOpen = false;
		const description = context.videos.length
			? 'I shared a video for context.'
			: context.images.length
				? `I shared ${context.images.length === 1 ? 'an image' : `${context.images.length} images`} for context.`
				: 'I shared a link preview for context.';
		await chatStore.sendMessage(description, {
			doNotRemember: true,
			images: context.images,
			videos: context.videos,
			urlContext: context.urlContext
		});
	}

	async function savePendingMemory(index: number) {
		const memory = chatStore.pendingMemories[index];
		if (!memory) return;
		const saved = await memoryStore.saveSuggestion(memory);
		if (saved) chatStore.dismissPendingMemory(index);
	}

	function switchProvider() {
		settingsStore.setProvider(settingsStore.provider === 'deepseek' ? 'groq' : 'deepseek');
	}

	async function retryWithoutWebSearch() {
		if (chatStore.isWebSearchEnabled) chatStore.toggleWebSearch();
		await chatStore.retryLastMessage();
	}

	function handleSelectChat(id: string) {
		chatStore.selectConversation(id);
		setHistoryDrawer(false);
		scrollToBottom('auto');
	}

	function setHistoryDrawer(open: boolean) {
		const toggle = document.getElementById(
			'conversation-history-toggle'
		) as HTMLInputElement | null;
		if (toggle) toggle.checked = open;
	}

	// Dynamic title based on active companion
	let activeCompanionName = $derived(characterStore.activeCharacter.name);
</script>

<div class="relative flex min-h-0 flex-1 flex-col gap-4 overflow-hidden md:flex-row">
	<input id="conversation-history-toggle" type="checkbox" class="peer sr-only xl:hidden" />

	{#if historyPanelOpen}
		<aside
			class="ambient-panel hidden min-h-0 w-[280px] flex-shrink-0 overflow-hidden rounded-[2rem] xl:block"
			aria-label="Conversation history"
		>
			<ConversationHistory onSelect={handleSelectChat} />
		</aside>
	{/if}

	<!-- Center Chat Message Window -->
	<div
		class="ambient-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-none border-x-0 border-t-0 p-3 md:rounded-[2rem] md:border-x md:border-t md:p-5"
	>
		<!-- Chat header -->
		<header
			class="mb-2 grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-1 pb-2 select-none md:mb-3 md:pb-3"
		>
			<div class="row-span-2 h-11 w-11 shrink-0 md:h-14 md:w-14">
				<AvatarMoon detail="compact" />
			</div>
			<h2 class="font-display min-w-0 truncate text-base font-semibold text-soft-white md:text-lg">
				{activeConv?.title || `Chatting with ${activeCompanionName}`}
			</h2>
			<div class="flex shrink-0 items-center justify-end gap-1">
				<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
				<label
					for="conversation-history-toggle"
					role="button"
					tabindex="0"
					onkeydown={(event) => {
						if (event.key === 'Enter' || event.key === ' ') {
							event.preventDefault();
							setHistoryDrawer(true);
						}
					}}
					class="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-gray hover:bg-soft-white/6 md:h-9 md:w-9 xl:hidden"
					title="Open conversation history"
					aria-label="Open conversation history"
				>
					<History size={18} aria-hidden="true" />
				</label>
				<button
					type="button"
					onclick={() => (historyPanelOpen = !historyPanelOpen)}
					class="hidden h-9 w-9 items-center justify-center rounded-xl text-slate-gray hover:bg-soft-white/6 xl:inline-flex"
					title={historyPanelOpen ? 'Collapse conversation history' : 'Open conversation history'}
					aria-label={historyPanelOpen
						? 'Collapse conversation history'
						: 'Open conversation history'}
					aria-expanded={historyPanelOpen}
				>
					{#if historyPanelOpen}
						<PanelLeftClose size={18} aria-hidden="true" />
					{:else}
						<History size={18} aria-hidden="true" />
					{/if}
				</button>
				<button
					type="button"
					onclick={() => chatStore.createConversationArtifacts()}
					disabled={!activeConv || chatStore.isThinking || chatStore.isStreaming}
					class="hidden h-9 items-center gap-1.5 rounded-xl border border-border-subtle px-3 text-xs font-semibold text-pale-silver hover:bg-soft-white/5 disabled:opacity-50 sm:flex"
					title="Create conversation summary and action items"
				>
					<BookOpenText size={16} aria-hidden="true" />
					<span>Summary</span>
				</button>
				<button
					type="button"
					onclick={() => settingsStore.toggleVoiceOutput()}
					class="icon-button h-11 w-11 md:h-9 md:w-9 {settingsStore.voiceOutputEnabled
						? 'text-cyan-glow'
						: 'text-slate-gray'}"
					title={settingsStore.voiceOutputEnabled ? 'Mute MOONDAY voice' : 'Enable MOONDAY voice'}
					aria-label={settingsStore.voiceOutputEnabled
						? 'Mute MOONDAY voice'
						: 'Enable MOONDAY voice'}
					aria-pressed={settingsStore.voiceOutputEnabled}
				>
					{#if settingsStore.voiceOutputEnabled}
						<Volume2 size={18} aria-hidden="true" />
					{:else}
						<VolumeX size={18} aria-hidden="true" />
					{/if}
				</button>
				<button
					type="button"
					onclick={() => (breatheOpen = true)}
					class="icon-button h-11 w-11 text-slate-gray md:h-9 md:w-9"
					title="Breathe with me"
					aria-label="Breathe with me"
					aria-haspopup="dialog"
				>
					<Wind size={18} aria-hidden="true" />
				</button>
				<button
					type="button"
					onclick={() => (drawerOpen = !drawerOpen)}
					class="icon-button h-11 w-11 text-slate-gray md:h-9 md:w-9"
					title="Open companion context"
					aria-label="Open companion context"
					aria-expanded={drawerOpen}
				>
					<Settings2 size={18} aria-hidden="true" />
				</button>
			</div>

			<p class="flex min-w-0 items-center gap-2 text-xs text-slate-gray">
				<span
					class="h-1.5 w-1.5 shrink-0 rounded-full bg-moon-amber shadow-[0_0_9px_var(--color-moon-amber)]"
					aria-hidden="true"
				></span>
				<!-- The name ellipsizes first so the activity label always stays visible. -->
				<span class="flex min-w-0 {uiStore.activity === 'speaking' ? 'text-moon-amber' : ''}">
					<span class="truncate">{activeCompanionName}</span>
					<span class="shrink-0 whitespace-pre">{` · ${uiStore.activityLabel}`}</span>
				</span>
			</p>
			<div class="justify-self-end">
				<label class="sr-only" for="response-language">Response language</label>
				<select
					id="response-language"
					value={settingsStore.responseLanguage}
					onchange={(event) =>
						settingsStore.setResponseLanguage(
							(event.currentTarget as HTMLSelectElement).value as 'auto' | 'en' | 'id'
						)}
					class="select-dark min-h-11 py-1 text-xs md:min-h-9"
					title="Response language"
				>
					<option value="auto">Auto language</option>
					<option value="en">English</option>
					<option value="id">Bahasa Indonesia</option>
				</select>
			</div>
		</header>
		<BreatheWithMe bind:open={breatheOpen} />

		{#if chatStore.error}
			<div
				role="alert"
				class="mb-3 flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-soft-red/10 border border-soft-red/20 text-xs text-soft-red"
			>
				<div class="min-w-0">
					<span>{chatStore.error}</span>
					<div class="mt-2 flex flex-wrap gap-2">
						<button
							type="button"
							onclick={() => chatStore.retryLastMessage()}
							class="font-semibold hover:text-soft-white">Retry</button
						>
						<button
							type="button"
							onclick={switchProvider}
							class="font-semibold hover:text-soft-white">Switch provider</button
						>
						{#if chatStore.isWebSearchEnabled}
							<button
								type="button"
								onclick={retryWithoutWebSearch}
								class="font-semibold hover:text-soft-white">Continue without web search</button
							>
						{/if}
					</div>
				</div>
				<button
					type="button"
					onclick={() => (chatStore.error = null)}
					aria-label="Dismiss chat error"
					class="icon-button shrink-0 text-soft-red hover:text-soft-white"
				>
					<X size={16} aria-hidden="true" />
				</button>
			</div>
		{/if}

		{#if chatStore.artifacts}
			<div
				class="mb-3 rounded-xl border border-cyan-glow/20 bg-cyan-glow/5 p-3 text-xs text-slate-gray"
			>
				<p class="font-semibold text-pale-silver">Conversation recap</p>
				<p class="mt-1 leading-relaxed">{chatStore.artifacts.summary}</p>
				{#if chatStore.artifacts.actionItems.length > 0}
					<p class="mt-3 font-semibold text-pale-silver">Possible next steps</p>
					<ul class="mt-1 list-disc space-y-1 pl-4">
						{#each chatStore.artifacts.actionItems as item (item)}<li>{item}</li>{/each}
					</ul>
				{/if}
			</div>
		{/if}

		{#if chatStore.usedMemories.length > 0}
			<div
				class="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-cyan-glow/15 bg-cyan-glow/5 px-3 py-2 text-xs text-slate-gray"
			>
				<span class="font-semibold text-pale-silver">Using context:</span>
				{#each chatStore.usedMemories as memory (memory.id)}
					<span
						class="inline-flex items-center gap-1 rounded-full border border-cyan-glow/20 px-2 py-0.5 text-cyan-glow"
						title={memory.type}
					>
						{memory.title}
						<button
							type="button"
							onclick={() => chatStore.dismissUsedMemory(memory.id)}
							aria-label={`Dismiss ${memory.title}`}
							class="hover:text-soft-white"
						>
							<X size={12} aria-hidden="true" />
						</button>
					</span>
				{/each}
				<button
					type="button"
					onclick={() => (window.location.href = '/memories')}
					class="ml-auto font-semibold text-pale-silver hover:text-cyan-glow">Edit memories</button
				>
			</div>
		{/if}

		{#if chatStore.pendingMemories.length > 0}
			<div
				class="mb-3 rounded-xl border border-violet-glow/20 bg-violet-glow/6 p-3 text-xs text-slate-gray"
			>
				<p class="font-semibold text-pale-silver">
					MOONDAY found context that may be useful later.
				</p>
				<p class="mt-1">Nothing is remembered unless you choose to save it.</p>
				<div class="mt-3 space-y-2">
					{#each chatStore.pendingMemories as memory, index (`${memory.title}-${index}`)}
						<div
							class="flex items-start justify-between gap-3 rounded-lg border border-slate-gray/10 bg-deep-navy/30 px-3 py-2"
						>
							<div class="min-w-0">
								<p class="font-semibold text-pale-silver">{memory.title}</p>
								<p class="mt-0.5 line-clamp-2">{memory.content}</p>
							</div>
							<div class="flex shrink-0 gap-2">
								<button
									type="button"
									onclick={() => savePendingMemory(index)}
									class="font-semibold text-cyan-glow hover:text-soft-white">Save</button
								>
								<button
									type="button"
									onclick={() => chatStore.dismissPendingMemory(index)}
									class="hover:text-pale-silver">Not now</button
								>
							</div>
						</div>
					{/each}
				</div>
			</div>
		{/if}

		<!-- Scrollable Messages Container -->
		<div
			bind:this={scrollContainer}
			onscroll={handleMessagesScroll}
			class="min-h-0 flex-1 scroll-pt-2 overflow-y-auto overscroll-contain px-1 pt-2"
		>
			<div bind:this={threadContent}>
				{#if activeConv && chatStore.hasOlderMessages[activeConv.id]}
					<div class="flex justify-center py-3">
						<button
							type="button"
							onclick={loadEarlierMessages}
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
								onclick={() =>
									handleSend(dailyContinuity?.prompt || 'Let’s continue where we left off.')}
								class="rounded-lg border border-slate-gray/15 px-2.5 py-1.5 text-pale-silver hover:border-cyan-glow/50"
								>Continue</button
							>
							<button
								type="button"
								onclick={() => handleSend('Help me reflect on yesterday before I begin today.')}
								class="rounded-lg border border-slate-gray/15 px-2.5 py-1.5 text-pale-silver hover:border-cyan-glow/50"
								>Reflect</button
							>
							<button
								type="button"
								onclick={() => (dailyPromptDismissed = true)}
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
									onclick={() => handleSend(prompt)}
									class="dark-section w-full cursor-pointer rounded-2xl px-4 py-3 text-sm text-pale-silver transition-colors hover:border-cyan-glow/35 hover:bg-cyan-glow/8"
								>
									{prompt}
								</button>
							{/each}
							<button
								type="button"
								onclick={() => (coViewerOpen = true)}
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

		<!-- Chat Input Area -->
		<div class="mt-2 pt-3">
			{#if multimodalOpen}
				<MultimodalContextComposer
					onReady={handleMultimodalContext}
					onClose={() => (multimodalOpen = false)}
				/>
			{/if}
			{#if coViewerOpen}
				<CoViewerComposer onSubmit={handleCoViewerSubmit} onClose={() => (coViewerOpen = false)} />
			{/if}
			<ChatInput
				onSend={handleSend}
				isThinking={isThinkingOrStreaming}
				doNotRemember={doNotRememberNextMessage}
				onToggleDoNotRemember={() => (doNotRememberNextMessage = !doNotRememberNextMessage)}
				onAddContext={() => {
					coViewerOpen = false;
					multimodalOpen = !multimodalOpen;
				}}
				onAddCoViewer={() => {
					multimodalOpen = false;
					coViewerOpen = !coViewerOpen;
				}}
			/>
		</div>
	</div>

	<label
		for="conversation-history-toggle"
		class="absolute inset-0 z-30 hidden bg-deep-navy/70 backdrop-blur-sm peer-checked:block xl:hidden"
		aria-label="Close conversation history"
	></label>
	<aside
		class="absolute inset-y-0 left-0 z-40 hidden w-[min(320px,88vw)] overflow-hidden rounded-r-3xl border-r border-border-subtle shadow-2xl peer-checked:block xl:hidden"
		aria-label="Conversation history"
	>
		<ConversationHistory onSelect={handleSelectChat} />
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

	<!-- Right Drawer (Remembered Context / Memories & Settings Drawer) -->
	{#if drawerOpen}
		<div
			class="ambient-panel absolute inset-y-0 right-0 z-30 flex w-full animate-[slideIn_0.3s_ease-out] flex-col rounded-3xl p-6 shadow-2xl sm:w-80 sm:rounded-r-none sm:rounded-l-3xl"
		>
			<div
				class="flex justify-between items-center pb-4 border-b border-slate-gray/10 mb-6 select-none"
			>
				<h3 class="font-display font-bold text-soft-white text-md">Companion context</h3>
				<button
					type="button"
					onclick={() => (drawerOpen = false)}
					class="icon-button h-11 w-11 text-slate-gray md:h-9 md:w-9"
					title="Close companion context"
					aria-label="Close companion context"
				>
					<X size={18} aria-hidden="true" />
				</button>
			</div>

			<!-- Drawer Scrollable Content -->
			<div class="flex-1 overflow-y-auto space-y-6 pr-1 select-none">
				<!-- Recalled Memories Panel -->
				<div class="space-y-3">
					<div
						class="flex items-center justify-between text-xs font-bold text-slate-gray uppercase tracking-wider"
					>
						<span>Saved Memories ({memoryStore.list.length})</span>
						<a
							href={resolveRoute('/memories')}
							class="text-xs text-cyan-glow hover:underline normal-case">Manage</a
						>
					</div>

					<div class="space-y-2 max-h-[220px] overflow-y-auto">
						{#each memoryStore.list as memory (memory.id)}
							<div
								class="p-3 bg-deep-navy/55 border border-slate-gray/5 rounded-xl text-xs space-y-1"
							>
								<div class="flex justify-between items-center">
									<span class="font-bold text-pale-silver truncate max-w-[120px]"
										>{memory.title}</span
									>
									<span
										class="rounded bg-slate-gray/10 px-1 text-xs uppercase tracking-wide text-slate-gray"
									>
										{memory.type.replace('_', ' ')}
									</span>
								</div>
								<p class="text-xs leading-normal text-slate-gray">{memory.content}</p>
							</div>
						{:else}
							<div
								class="rounded-xl border border-dashed border-slate-gray/10 bg-deep-navy/35 p-3 py-6 text-center text-xs text-slate-gray"
							>
								No memories saved yet. MOONDAY will suggest useful context for your review.
							</div>
						{/each}
					</div>
				</div>

				<!-- AI Settings (Provider & active character specs) -->
				<div class="space-y-4 pt-4 border-t border-slate-gray/10">
					<!-- Provider Selector -->
					<ProviderSelector />

					<!-- Quick companion info -->
					<div class="space-y-1">
						<p class="block text-xs font-semibold text-slate-gray uppercase tracking-wider">
							Active companion
						</p>
						<div
							class="p-3 bg-deep-navy/55 border border-slate-gray/5 rounded-xl flex items-center justify-between"
						>
							<span class="text-xs font-bold text-pale-silver">{activeCompanionName}</span>
							<a href={resolveRoute('/settings')} class="text-xs text-cyan-glow hover:underline"
								>Change</a
							>
						</div>
					</div>

					<!-- Per-conversation memory switch -->
					<div
						class="flex items-center justify-between p-3 bg-deep-navy/55 border border-slate-gray/5 rounded-xl"
					>
						<div class="flex flex-col">
							<span class="text-xs font-semibold text-pale-silver">Remember in this chat</span>
							<span class="text-xs text-slate-gray">Suggest memories for your review</span>
						</div>
						<button
							onclick={() =>
								activeConv &&
								chatStore.setConversationMemoryExtraction(
									activeConv.id,
									activeConv.memoryExtractionEnabled === false
								)}
							aria-label="Toggle memories for this conversation"
							aria-pressed={activeConv?.memoryExtractionEnabled !== false}
							disabled={!activeConv}
							class="w-9 h-5 rounded-full p-0.5 transition-colors duration-300 cursor-pointer disabled:cursor-not-allowed {activeConv?.memoryExtractionEnabled !==
							false
								? 'bg-cyan-glow'
								: 'bg-slate-gray/30'}"
						>
							<div
								class="h-4 w-4 rounded-full border border-cyan-glow/35 bg-deep-navy transition-transform duration-300"
								class:translate-x-4={activeConv?.memoryExtractionEnabled !== false}
							></div>
						</button>
					</div>
				</div>
			</div>

			<!-- Drawer Footer Action -->
			<div class="pt-4 border-t border-slate-gray/10 mt-4 select-none">
				<button
					onclick={() => (clearChatDialogOpen = true)}
					class="w-full py-2 px-3 border border-soft-red/20 text-soft-red/80 hover:bg-soft-red/10 rounded-xl text-xs font-semibold transition-all duration-300 cursor-pointer"
				>
					Clear Chat History
				</button>
			</div>
		</div>
	{/if}
</div>

<Dialog
	bind:open={clearChatDialogOpen}
	title="Clear chat history?"
	description="This will delete the messages in this conversation. Your saved memories will not be affected."
	variant="destructive"
	confirmLabel="Clear chat"
	onconfirm={async () => {
		if (activeConv) await chatStore.deleteConversation(activeConv.id);
		drawerOpen = false;
	}}
/>

<style>
	@keyframes slideIn {
		from {
			transform: translateX(100%);
		}
		to {
			transform: translateX(0);
		}
	}
</style>

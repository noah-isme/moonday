<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { createThreadScroll } from '$lib/chat/thread-scroll.svelte';
	import { createVoicePlayback } from '$lib/chat/voice-playback.svelte';
	import { chatStore } from '$lib/stores/chat.svelte';
	import { characterStore } from '$lib/stores/character.svelte';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import { memoryStore } from '$lib/stores/memory.svelte';
	import { voiceStore } from '$lib/stores/voice.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import ChatInput from '$lib/components/ChatInput.svelte';
	import CoViewerComposer from '$lib/components/CoViewerComposer.svelte';
	import { buildCoViewerPayload, type CoViewerSubmission } from '$lib/chat/co-viewer-payload';
	import type { ImageAttachment, UrlContext, VideoAttachment } from '$lib/types/multimodal';
	import MultimodalContextComposer from '$lib/components/MultimodalContextComposer.svelte';
	import ConversationHistory from '$lib/components/ConversationHistory.svelte';
	import Dialog from '$lib/components/Dialog.svelte';
	import BreatheWithMe from '$lib/components/BreatheWithMe.svelte';
	import ChatHeader from '$lib/components/chat/ChatHeader.svelte';
	import ChatNotices from '$lib/components/chat/ChatNotices.svelte';
	import ChatThread from '$lib/components/chat/ChatThread.svelte';
	import CompanionContextDrawer from '$lib/components/chat/CompanionContextDrawer.svelte';
	import MobileHistoryDrawer, {
		setHistoryDrawer
	} from '$lib/components/chat/MobileHistoryDrawer.svelte';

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

	const threadScroll = createThreadScroll({
		getContainer: () => scrollContainer,
		getContent: () => threadContent,
		isActive: () => true
	});
	const { scrollToBottom, handleMessagesScroll, loadEarlierMessages } = threadScroll;
	createVoicePlayback();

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
		threadScroll.dispose();
		// Stop any speech synthesis when leaving chat
		voiceStore.stopSpeaking();
	});

	async function handleSend(text: string) {
		// Sending is an explicit request to see what comes back, so re-pin even if
		// the reader had scrolled up while composing.
		threadScroll.stickToBottom = true;
		voiceStore.stopSpeaking(); // Stop speaking user's current speech if they type/send new message
		const doNotRemember = doNotRememberNextMessage;
		doNotRememberNextMessage = false;
		await chatStore.sendMessage(text, { doNotRemember });
	}

	async function handleCoViewerSubmit(submission: CoViewerSubmission) {
		const payload = buildCoViewerPayload(submission);
		if (!payload) return;
		threadScroll.stickToBottom = true;
		// Close only once the server accepts the send. On a rejection (e.g. no
		// vision-capable provider for a screenshot) the composer stays open with its
		// attachments so the user can remove one or switch provider and resend;
		// the reason shows in the chat error banner.
		await chatStore.sendMessage(payload.message, {
			...payload.options,
			onAccepted: () => (coViewerOpen = false)
		});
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
		<ChatHeader
			{activeConv}
			{activeCompanionName}
			bind:historyPanelOpen
			bind:drawerOpen
			bind:breatheOpen
			onSummary={() => chatStore.createConversationArtifacts()}
			onToggleHistoryDrawer={() => setHistoryDrawer(true)}
		/>
		<BreatheWithMe bind:open={breatheOpen} />

		<ChatNotices
			onRetry={() => chatStore.retryLastMessage()}
			onSwitchProvider={switchProvider}
			onRetryWithoutWebSearch={retryWithoutWebSearch}
			onSavePendingMemory={savePendingMemory}
		/>

		<ChatThread
			{activeConv}
			{messages}
			{activeCompanionName}
			{awaitingFirstToken}
			{emptyAssistantShellId}
			{hasConversationMessages}
			{lastAssistantId}
			{showStarterPrompts}
			{showDailyContinuity}
			{dailyContinuity}
			{starterPrompts}
			onSend={handleSend}
			onOpenCoViewer={() => (coViewerOpen = true)}
			onDismissDailyPrompt={() => (dailyPromptDismissed = true)}
			onLoadEarlier={loadEarlierMessages}
			bind:scrollContainer
			bind:threadContent
			onscroll={handleMessagesScroll}
		/>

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

	<MobileHistoryDrawer onSelect={handleSelectChat} />

	<!-- Right Drawer (Remembered Context / Memories & Settings Drawer) -->
	<CompanionContextDrawer
		bind:open={drawerOpen}
		{activeConv}
		{activeCompanionName}
		onClearChat={() => (clearChatDialogOpen = true)}
	/>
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

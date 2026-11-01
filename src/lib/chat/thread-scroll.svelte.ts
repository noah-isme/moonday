import { tick } from 'svelte';
import { chatStore } from '$lib/stores/chat.svelte';

// How close to the bottom still counts as "following along".
const STICK_TO_BOTTOM_PX = 80;

interface ThreadScrollOptions {
	getContainer: () => HTMLDivElement | null;
	getContent: () => HTMLDivElement | null;
	isActive: () => boolean;
}

/**
 * Scroll behaviour for the chat thread. Must be called during component
 * initialisation because it registers `$effect`s.
 */
export function createThreadScroll({ getContainer, getContent, isActive }: ThreadScrollOptions) {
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
		const scrollContainer = getContainer();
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
		const container = getContainer();
		if (!container || !chatStore.activeId) return;
		const conversationId = chatStore.activeId;
		const previousHeight = container.scrollHeight;
		const previousTop = container.scrollTop;
		const loaded = await chatStore.loadOlderMessages(conversationId);
		if (!loaded || chatStore.activeId !== conversationId) return;

		await tick();
		const scrollContainer = getContainer();
		if (scrollContainer) {
			scrollContainer.scrollTop = previousTop + (scrollContainer.scrollHeight - previousHeight);
			stickToBottom = false;
		}
	}

	// Auto-scroll to bottom of chat
	async function scrollToBottom(behavior: 'auto' | 'smooth' = 'smooth') {
		await tick();
		if (getContainer()) {
			// The JS `behavior` option overrides the CSS scroll-behavior that the
			// reduced-motion block resets, so honour the preference explicitly.
			const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
			const pinToBottom = () => {
				const scrollContainer = getContainer();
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
		if (!isActive()) return;
		const messages = chatStore.activeMessages;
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
		const threadContent = getContent();
		if (!threadContent || typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(() => {
			const scrollContainer = getContainer();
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

	function dispose() {
		if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
	}

	return {
		get stickToBottom() {
			return stickToBottom;
		},
		set stickToBottom(value: boolean) {
			stickToBottom = value;
		},
		handleMessagesScroll,
		scrollToBottom,
		loadEarlierMessages,
		dispose
	};
}

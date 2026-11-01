import { chatStore } from '$lib/stores/chat.svelte';
import { settingsStore } from '$lib/stores/settings.svelte';
import { voiceStore } from '$lib/stores/voice.svelte';

/**
 * Speaks a completed assistant reply when voice output is on. Must be called
 * during component initialisation because it registers an `$effect`.
 */
export function createVoicePlayback() {
	// Speak only a completed assistant response. Streaming first adds an empty shell, so counting
	// messages would otherwise attempt synthesis before any text has arrived.
	let voiceConversationId = $state<string | null>(null);
	let lastSpokenAssistantId = $state<string | null>(null);
	$effect(() => {
		const messages = chatStore.activeMessages;
		const activeConv = chatStore.activeConversation;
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
}

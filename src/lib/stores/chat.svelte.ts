import { browser } from '$app/environment';
import { SvelteDate, SvelteSet, SvelteURLSearchParams } from 'svelte/reactivity';
import { characterStore } from './character.svelte';
import { settingsStore } from './settings.svelte';
import { uiStore } from '$lib/stores/ui.svelte';
import { isEmotionLabel, UNKNOWN_CONFIDENCE } from '$lib/emotion/palette';
import { pulseForToken } from '$lib/moon/mouth';
import type { CoViewerMode } from '$lib/types/co-viewer';
import type { ImageAttachment, UrlContext, VideoAttachment } from '$lib/types/multimodal';
import type { ResponseFeedbackType } from '$lib/types/feedback';

export interface ChatMessage {
	id: string;
	role: 'user' | 'assistant' | 'system';
	content: string;
	/** True once this message has a durable database ID. */
	persisted?: boolean;
	emotionLabel?: string;
	moodScore?: number;
	/** Classifier confidence from the live start event; not persisted. */
	emotionConfidence?: number;
	status?: string;
	createdAt: string;
}

export interface Conversation {
	id: string;
	title: string;
	activeCharacterId: string;
	/** UI-facing tone; the persisted character ID is a database UUID. */
	characterTone?: string;
	summary?: string;
	memoryExtractionEnabled?: boolean;
	lastEmotionLabel?: string;
	lastMoodScore?: number;
	createdAt: string;
	updatedAt: string;
}

export interface UsedMemoryContext {
	id: string;
	title: string;
	type: string;
}

export interface PendingMemory {
	type:
		| 'core_memory'
		| 'preference'
		| 'emotional_pattern'
		| 'project_memory'
		| 'relationship_context'
		| 'personal_goal'
		| 'recurring_problem'
		| 'reflection';
	title: string;
	content: string;
	importance: number;
	confidence: number;
	sourceConversationId: string;
	sourceMessageId: string;
}

export interface ConversationArtifacts {
	summary: string;
	actionItems: string[];
}

/**
 * Coalesce streamed tokens into at most one state write per animation frame.
 *
 * Tokens arrive far faster than the screen repaints. Applying each one directly
 * re-renders the message bubble hundreds of times per reply and re-parses its
 * markdown from scratch on every update, which is quadratic in reply length.
 */
function createTokenBatcher(apply: (text: string) => void) {
	let pending = '';
	let handle: number | null = null;

	const flush = () => {
		handle = null;
		if (!pending) return;
		const text = pending;
		pending = '';
		apply(text);
	};

	return {
		push(text: string) {
			pending += text;
			if (handle !== null) return;
			if (typeof requestAnimationFrame === 'function') {
				handle = requestAnimationFrame(flush);
			} else {
				flush();
			}
		},
		/**
		 * Apply anything buffered right now. Must run before the local message ID is
		 * swapped for the server one, otherwise a late frame writes to an ID that no
		 * longer exists and the tail of the reply is silently dropped.
		 */
		flushNow() {
			if (handle !== null && typeof cancelAnimationFrame === 'function') {
				cancelAnimationFrame(handle);
			}
			handle = null;
			flush();
		}
	};
}

/**
 * Token batcher for an assistant reply that also drives the moon: every pushed
 * token pulses the mouth envelope (no reactive write), and every applied frame
 * keeps the turn activity at 'speaking'. `apply` is the loop's own closure, so
 * it keeps resolving the message by its current key after server IDs are adopted.
 */
function withMouthPulse(apply: (text: string) => void) {
	const batcher = createTokenBatcher((text) => {
		apply(text);
		uiStore.setActivity('speaking');
	});
	return {
		push(text: string) {
			uiStore.mouth.pulse(pulseForToken(text));
			batcher.push(text);
		},
		flushNow() {
			batcher.flushNow();
		}
	};
}

type StartEmotionUpdates = Pick<ChatMessage, 'emotionLabel' | 'moodScore' | 'emotionConfidence'>;

/**
 * Apply the SSE `start` emotion (the classification of the user's message) to the
 * assistant message and the moon, then mark the turn as speaking. Labels are
 * validated before use; a missing confidence falls back to `UNKNOWN_CONFIDENCE`.
 */
function applyStartEmotion(
	data: { emotion?: { primaryEmotion?: unknown; moodScore?: unknown; confidence?: unknown } },
	updateMessage: (updates: StartEmotionUpdates) => void
) {
	const emotion = data.emotion;
	if (emotion) {
		const label = isEmotionLabel(emotion.primaryEmotion) ? emotion.primaryEmotion : 'neutral';
		const moodScore = typeof emotion.moodScore === 'number' ? emotion.moodScore : 0;
		const confidence =
			typeof emotion.confidence === 'number' ? emotion.confidence : UNKNOWN_CONFIDENCE;
		updateMessage({ emotionLabel: label, moodScore, emotionConfidence: confidence });
		uiStore.setAffect({ label, confidence, moodScore });
	} else {
		updateMessage({ emotionLabel: 'neutral', moodScore: 0 });
	}
	uiStore.setActivity('speaking');
}

export class ChatStore {
	conversations = $state<Conversation[]>([]);
	activeId = $state<string | null>(null);
	messages = $state<Record<string, ChatMessage[]>>({}); // Indexed by conversation ID
	isThinking = $state<boolean>(false);
	isStreaming = $state<boolean>(false);
	isRerolling = $state<boolean>(false);
	isWebSearchEnabled = $state<boolean>(false);
	error = $state<string | null>(null);
	usedMemories = $state<UsedMemoryContext[]>([]);
	pendingMemories = $state<PendingMemory[]>([]);
	artifacts = $state<ConversationArtifacts | null>(null);
	lastSentMessage = $state<string | null>(null);
	isLoading = $state<boolean>(false);
	hasOlderMessages = $state<Record<string, boolean>>({});
	loadingOlderConversationId = $state<string | null>(null);
	private isCreatingConversation = false;

	toggleWebSearch() {
		this.isWebSearchEnabled = !this.isWebSearchEnabled;
	}

	dismissUsedMemory(id: string) {
		this.usedMemories = this.usedMemories.filter((memory) => memory.id !== id);
	}

	async recordResponseFeedback(messageId: string, feedbackType: ResponseFeedbackType) {
		try {
			const response = await fetch('/api/feedback', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ messageId, feedbackType })
			});
			if (!response.ok) throw new Error(await this.getResponseError(response));
			return true;
		} catch (error) {
			this.error = error instanceof Error ? error.message : 'Unable to save feedback.';
			return false;
		}
	}

	dismissPendingMemory(index: number) {
		this.pendingMemories = this.pendingMemories.filter((_, itemIndex) => itemIndex !== index);
	}

	async setConversationMemoryExtraction(id: string, enabled: boolean) {
		this.error = null;
		try {
			const response = await fetch(`/api/conversations/${id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ memoryExtractionEnabled: enabled })
			});
			if (!response.ok) throw new Error(await this.getResponseError(response));
			const { conversation } = (await response.json()) as { conversation: Conversation };
			this.conversations = this.conversations.map((item) =>
				item.id === id ? { ...item, ...conversation } : item
			);
			return true;
		} catch (error) {
			this.error = error instanceof Error ? error.message : 'Unable to update memory controls.';
			return false;
		}
	}

	async retryLastMessage() {
		if (this.lastSentMessage) await this.sendMessage(this.lastSentMessage);
	}

	activeConversation = $derived.by(() => {
		return this.conversations.find((c) => c.id === this.activeId) || null;
	});

	activeMessages = $derived.by(() => {
		if (!this.activeId) return [];
		return this.messages[this.activeId] || [];
	});

	constructor() {
		if (browser) {
			void this.hydrateFromServer();
		}
	}

	private async hydrateFromServer() {
		this.isLoading = true;
		try {
			const response = await fetch('/api/conversations');
			if (!response.ok) throw new Error('Unable to load conversations');

			const data = (await response.json()) as {
				conversations: Conversation[];
				messages: Record<string, ChatMessage[]>;
				hasOlderMessages?: Record<string, boolean>;
			};
			if (data.conversations.length > 0) {
				this.conversations = data.conversations;
				this.hasOlderMessages = data.hasOlderMessages || {};
				this.messages = Object.fromEntries(
					Object.entries(data.messages).map(([conversationId, messages]) => [
						conversationId,
						messages.map((message) => ({ ...message, persisted: true }))
					])
				);
				// Keep the selected server conversation when refreshing; otherwise open the most recent one.
				this.activeId =
					this.activeId &&
					data.conversations.some((conversation) => conversation.id === this.activeId)
						? this.activeId
						: data.conversations[0].id;
			} else {
				await this.createNewConversation();
			}
		} catch (error) {
			console.warn('Unable to load saved conversations.', error);
			this.error = 'Unable to load saved conversations. Please refresh and try again.';
		} finally {
			this.isLoading = false;
		}
	}

	async loadOlderMessages(conversationId: string) {
		if (
			this.loadingOlderConversationId ||
			this.hasOlderMessages[conversationId] === false ||
			!this.messages[conversationId]?.length
		) {
			return 0;
		}

		const earliest = this.messages[conversationId][0];
		this.loadingOlderConversationId = conversationId;
		this.error = null;
		try {
			const params = new SvelteURLSearchParams({
				conversationId,
				before: earliest.createdAt,
				beforeId: earliest.id,
				limit: '40'
			});
			const response = await fetch(`/api/conversations?${params.toString()}`);
			if (!response.ok) throw new Error(await this.getResponseError(response));
			const data = (await response.json()) as { messages: ChatMessage[]; hasMore: boolean };
			const existingIds = new SvelteSet(this.messages[conversationId].map((message) => message.id));
			const olderMessages = data.messages
				.filter((message) => !existingIds.has(message.id))
				.map((message) => ({ ...message, persisted: true }));

			this.messages[conversationId] = [...olderMessages, ...this.messages[conversationId]];
			this.hasOlderMessages = {
				...this.hasOlderMessages,
				[conversationId]: data.hasMore
			};
			return olderMessages.length;
		} catch (error) {
			this.error = error instanceof Error ? error.message : 'Unable to load earlier messages.';
			return 0;
		} finally {
			this.loadingOlderConversationId = null;
		}
	}

	private adoptServerIds(
		localConversationId: string,
		conversationId: string,
		userMessageId: string
	) {
		if (localConversationId !== conversationId) {
			const conversation = this.conversations.find((item) => item.id === localConversationId);
			if (conversation) conversation.id = conversationId;
			this.messages[conversationId] = this.messages[localConversationId] || [];
			delete this.messages[localConversationId];
			if (this.activeId === localConversationId) this.activeId = conversationId;
		}

		const currentMessages = this.messages[conversationId] || [];
		for (let index = currentMessages.length - 1; index >= 0; index--) {
			if (currentMessages[index].role === 'user') {
				currentMessages[index] = {
					...currentMessages[index],
					id: userMessageId,
					persisted: true
				};
				this.messages[conversationId] = [...currentMessages];
				break;
			}
		}
	}

	private async getResponseError(response: Response): Promise<string> {
		try {
			const payload = (await response.json()) as { error?: { message?: string } };
			if (payload.error?.message) return payload.error.message;
		} catch {
			// A non-JSON response still gets a clear status-based error below.
		}
		return `MOONDAY could not save or process this message (HTTP ${response.status}).`;
	}

	saveToLocalStorage() {
		// Conversations and messages are database-backed. Intentionally do not cache
		// them locally, which prevents stale browser-only chat sessions.
	}

	async createNewConversation() {
		if (this.isCreatingConversation) return null;
		this.isCreatingConversation = true;
		this.error = null;
		try {
			const response = await fetch('/api/conversations', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ characterId: characterStore.activeId })
			});
			if (!response.ok) throw new Error(await this.getResponseError(response));
			const data = (await response.json()) as {
				conversation: Conversation;
				messages: ChatMessage[];
			};
			const persistedMessages = data.messages.map((message) => ({ ...message, persisted: true }));
			this.conversations = [data.conversation, ...this.conversations];
			this.messages[data.conversation.id] = persistedMessages;
			this.hasOlderMessages = { ...this.hasOlderMessages, [data.conversation.id]: false };
			this.activeId = data.conversation.id;
			return data.conversation;
		} catch (error) {
			this.error = error instanceof Error ? error.message : 'Unable to create a new conversation.';
			return null;
		} finally {
			this.isCreatingConversation = false;
		}
	}

	async branchConversation(messageId: string) {
		if (!this.activeId || this.isThinking || this.isStreaming) return false;
		this.error = null;
		try {
			const response = await fetch('/api/conversations', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ sourceConversationId: this.activeId, sourceMessageId: messageId })
			});
			if (!response.ok) throw new Error(await this.getResponseError(response));
			const data = (await response.json()) as {
				conversation: Conversation;
				messages: ChatMessage[];
				hasMoreMessages?: boolean;
			};
			this.conversations = [data.conversation, ...this.conversations];
			this.messages[data.conversation.id] = data.messages.map((message) => ({
				...message,
				persisted: true
			}));
			this.hasOlderMessages = {
				...this.hasOlderMessages,
				[data.conversation.id]: data.hasMoreMessages ?? false
			};
			this.activeId = data.conversation.id;
			return true;
		} catch (error) {
			this.error =
				error instanceof Error ? error.message : 'Unable to create a conversation branch.';
			return false;
		}
	}

	async createConversationArtifacts() {
		if (!this.activeId) return null;
		this.error = null;
		try {
			const response = await fetch(`/api/conversations/${this.activeId}/artifacts`, {
				method: 'POST'
			});
			if (!response.ok) throw new Error(await this.getResponseError(response));
			this.artifacts = await response.json();
			return this.artifacts;
		} catch (error) {
			this.error =
				error instanceof Error ? error.message : 'Unable to create a conversation summary.';
			return null;
		}
	}

	selectConversation(id: string) {
		if (this.conversations.some((c) => c.id === id)) {
			this.activeId = id;
			// Sync character to match conversation context if possible
			const conv = this.conversations.find((c) => c.id === id);
			if (conv) {
				characterStore.selectCharacter(conv.characterTone || conv.activeCharacterId);
			}
		}
	}

	async deleteConversation(id: string) {
		if (this.isThinking || this.isStreaming) return false;
		this.error = null;
		try {
			const response = await fetch(`/api/conversations/${id}`, { method: 'DELETE' });
			if (!response.ok) throw new Error(await this.getResponseError(response));

			const remainingConversations = this.conversations.filter(
				(conversation) => conversation.id !== id
			);
			this.conversations = remainingConversations;
			delete this.messages[id];
			const remainingPagination = { ...this.hasOlderMessages };
			delete remainingPagination[id];
			this.hasOlderMessages = remainingPagination;

			if (this.activeId === id) {
				this.activeId = remainingConversations[0]?.id ?? null;
				if (!this.activeId) await this.createNewConversation();
			}
			return true;
		} catch (error) {
			this.error = error instanceof Error ? error.message : 'Unable to delete this conversation.';
			return false;
		}
	}

	async updateConversationTitle(id: string, newTitle: string) {
		this.error = null;
		try {
			const response = await fetch(`/api/conversations/${id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ title: newTitle })
			});
			if (!response.ok) throw new Error(await this.getResponseError(response));
			const { conversation } = (await response.json()) as { conversation: Conversation };
			this.conversations = this.conversations.map((item) =>
				item.id === id ? { ...item, ...conversation } : item
			);
			return true;
		} catch (error) {
			this.error = error instanceof Error ? error.message : 'Unable to rename this conversation.';
			return false;
		}
	}

	async sendMessage(
		content: string,
		options: {
			doNotRemember?: boolean;
			coViewerMode?: CoViewerMode;
			images?: ImageAttachment[];
			videos?: VideoAttachment[];
			urlContext?: UrlContext;
		} = {}
	) {
		if (!content.trim()) return;
		if (!this.activeId) await this.createNewConversation();
		if (!this.activeId) return;
		this.lastSentMessage = content.trim();
		this.usedMemories = [];

		// 1. Add User Message
		const userMsg: ChatMessage = {
			id: crypto.randomUUID(),
			role: 'user',
			content,
			createdAt: new SvelteDate().toISOString()
		};

		this.messages[this.activeId] = [...(this.messages[this.activeId] || []), userMsg];
		this.isThinking = true;
		this.error = null;
		this.saveToLocalStorage();

		uiStore.setActivity('thinking');

		const assistantMsgId = crypto.randomUUID();
		const localConversationId = this.activeId;

		try {
			// Call api route /api/chat
			const response = await fetch('/api/chat', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					conversationId: this.activeId,
					message: content,
					characterId: characterStore.activeId,
					provider: settingsStore.provider,
					language: settingsStore.responseLanguage,
					stream: true,
					enableWebSearch: this.isWebSearchEnabled,
					enableMemoryExtraction: settingsStore.memoryExtractionEnabled,
					doNotRemember: options.doNotRemember,
					coViewerMode: options.coViewerMode,
					images: options.images,
					videos: options.videos,
					urlContext: options.urlContext
				})
			});

			if (!response.ok) {
				throw new Error(await this.getResponseError(response));
			}

			const reader = response.body?.getReader();
			if (!reader) {
				throw new Error('Response body is not readable');
			}

			this.isStreaming = true;
			this.isThinking = false;

			// Add assistant message shell
			const assistantMsg: ChatMessage = {
				id: assistantMsgId,
				role: 'assistant',
				content: '',
				createdAt: new SvelteDate().toISOString()
			};
			this.messages[this.activeId] = [...(this.messages[this.activeId] || []), assistantMsg];

			const updateMessage = (updates: Partial<ChatMessage>) => {
				const currentMsgs = this.messages[this.activeId!] || [];
				const idx = currentMsgs.findIndex((m) => m.id === assistantMsgId);
				if (idx !== -1) {
					currentMsgs[idx] = {
						...currentMsgs[idx],
						...updates
					};
					this.messages[this.activeId!] = [...currentMsgs];
				}
			};

			const tokenBatcher = withMouthPulse((text) => {
				const msgs = this.messages[this.activeId!] || [];
				const msg = msgs.find((m) => m.id === assistantMsgId);
				const updates: Partial<ChatMessage> = { content: (msg ? msg.content : '') + text };
				if (msg?.status) {
					updates.status = undefined;
				}
				updateMessage(updates);
			});

			const decoder = new TextDecoder();
			let buffer = '';

			try {
				while (true) {
					const { done, value } = await reader.read();
					if (done) {
						uiStore.setActivity('idle');
						break;
					}

					buffer += decoder.decode(value, { stream: true });
					const lines = buffer.split('\n');
					buffer = lines.pop() || '';

					for (const line of lines) {
						const trimmed = line.trim();
						if (!trimmed) continue;

						if (trimmed.startsWith('data: ')) {
							const jsonStr = trimmed.slice(6);
							try {
								const data = JSON.parse(jsonStr);
								if (data.type === 'start') {
									this.usedMemories = Array.isArray(data.usedMemories) ? data.usedMemories : [];
									this.adoptServerIds(localConversationId, data.conversationId, data.userMessageId);
									const startedConversation = this.conversations.find(
										(conversation) => conversation.id === data.conversationId
									);
									if (
										startedConversation &&
										typeof data.conversationTitle === 'string' &&
										data.conversationTitle
									) {
										startedConversation.title = data.conversationTitle;
									}
									applyStartEmotion(data, updateMessage);
								} else if (data.type === 'status') {
									updateMessage({ status: data.message });
									// Re-arm the auto-idle so long tool calls keep the moon thinking.
									uiStore.setActivity('thinking');
								} else if (data.type === 'token') {
									tokenBatcher.push(data.content);
								} else if (data.type === 'done') {
									tokenBatcher.flushNow();
									const currentMsgs = this.messages[this.activeId!] || [];
									const msg = currentMsgs.find((m) => m.id === assistantMsgId);
									const finalEmotionLabel = msg?.emotionLabel;
									const finalMoodScore = msg?.moodScore;
									if (data.assistantMessageId) {
										updateMessage({ id: data.assistantMessageId, persisted: true });
									}
									if (Array.isArray(data.pendingMemories)) {
										this.pendingMemories = data.pendingMemories.map(
											(
												memory: Omit<PendingMemory, 'sourceConversationId' | 'sourceMessageId'>
											) => ({
												...memory,
												sourceConversationId: data.conversationId || this.activeId || '',
												sourceMessageId: data.userMessageId || ''
											})
										);
									}

									const conv = this.conversations.find(
										(c) => c.id === (data.conversationId || this.activeId)
									);
									if (conv) {
										if (typeof data.conversationTitle === 'string' && data.conversationTitle) {
											conv.title = data.conversationTitle;
										}
										conv.lastEmotionLabel = finalEmotionLabel;
										conv.lastMoodScore = finalMoodScore;
										conv.updatedAt = new SvelteDate().toISOString();
									}
									uiStore.setActivity('idle');
								} else if (data.type === 'error') {
									this.error = data.error?.message || 'MOONDAY could not complete this reply.';
									uiStore.setActivity('idle');
									return;
								}
							} catch {
								console.error('Error parsing SSE line:');
							}
						}
					}
				}

				tokenBatcher.flushNow();

				if (buffer && buffer.startsWith('data: ')) {
					const jsonStr = buffer.slice(6);
					try {
						const data = JSON.parse(jsonStr);
						if (data.type === 'token') {
							const currentMsgs = this.messages[this.activeId!] || [];
							const msg = currentMsgs.find((m) => m.id === assistantMsgId);
							const currentContent = msg ? msg.content : '';
							updateMessage({ content: currentContent + data.content });
						}
					} catch {
						// Ignore
					}
				}
			} finally {
				tokenBatcher.flushNow();
				// Flushing applies buffered text, which re-arms 'speaking'; the stream is over either way.
				uiStore.setActivity('idle');
				reader.releaseLock();
				this.isStreaming = false;
			}
		} catch (err) {
			uiStore.setActivity('idle');
			console.error('Chat request failed:', err);
			this.error = err instanceof Error ? err.message : 'Unable to send message. Please try again.';
		} finally {
			this.isThinking = false;
			this.saveToLocalStorage();
		}
	}

	async editMessage(messageId: string, newContent: string) {
		if (!newContent.trim() || !this.activeId) return;

		const conversationId = this.activeId;
		const currentMsgs = this.messages[conversationId] || [];
		const index = currentMsgs.findIndex((m) => m.id === messageId);
		if (index === -1) return;

		// Slice the local messages array to discard all messages after that index
		const slicedMsgs = currentMsgs.slice(0, index + 1);
		// Update the edited message content
		slicedMsgs[index] = {
			...slicedMsgs[index],
			content: newContent
		};
		this.messages[conversationId] = slicedMsgs;

		this.isThinking = true;
		this.error = null;
		this.saveToLocalStorage();

		uiStore.setActivity('thinking');

		const assistantMsgId = crypto.randomUUID();

		try {
			const response = await fetch('/api/chat', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					conversationId,
					message: newContent,
					characterId: characterStore.activeId,
					provider: settingsStore.provider,
					language: settingsStore.responseLanguage,
					stream: true,
					editId: messageId,
					enableWebSearch: this.isWebSearchEnabled,
					enableMemoryExtraction: settingsStore.memoryExtractionEnabled
				})
			});

			if (!response.ok) {
				throw new Error(await this.getResponseError(response));
			}

			const reader = response.body?.getReader();
			if (!reader) {
				throw new Error('Response body is not readable');
			}

			this.isStreaming = true;
			this.isThinking = false;

			// Add assistant message shell
			const assistantMsg: ChatMessage = {
				id: assistantMsgId,
				role: 'assistant',
				content: '',
				createdAt: new SvelteDate().toISOString()
			};
			this.messages[conversationId] = [...(this.messages[conversationId] || []), assistantMsg];

			const updateMessage = (updates: Partial<ChatMessage>) => {
				const msgs = this.messages[conversationId] || [];
				const idx = msgs.findIndex((m) => m.id === assistantMsgId);
				if (idx !== -1) {
					msgs[idx] = {
						...msgs[idx],
						...updates
					};
					this.messages[conversationId] = [...msgs];
				}
			};

			const tokenBatcher = withMouthPulse((text) => {
				const msgs = this.messages[conversationId] || [];
				const msg = msgs.find((m) => m.id === assistantMsgId);
				const updates: Partial<ChatMessage> = { content: (msg ? msg.content : '') + text };
				if (msg?.status) {
					updates.status = undefined;
				}
				updateMessage(updates);
			});

			const decoder = new TextDecoder();
			let buffer = '';

			try {
				while (true) {
					const { done, value } = await reader.read();
					if (done) {
						uiStore.setActivity('idle');
						break;
					}

					buffer += decoder.decode(value, { stream: true });
					const lines = buffer.split('\n');
					buffer = lines.pop() || '';

					for (const line of lines) {
						const trimmed = line.trim();
						if (!trimmed) continue;

						if (trimmed.startsWith('data: ')) {
							const jsonStr = trimmed.slice(6);
							try {
								const data = JSON.parse(jsonStr);
								if (data.type === 'start') {
									applyStartEmotion(data, updateMessage);
								} else if (data.type === 'status') {
									updateMessage({ status: data.message });
									// Re-arm the auto-idle so long tool calls keep the moon thinking.
									uiStore.setActivity('thinking');
								} else if (data.type === 'token') {
									tokenBatcher.push(data.content);
								} else if (data.type === 'done') {
									tokenBatcher.flushNow();
									const msgs = this.messages[conversationId] || [];
									const msg = msgs.find((m) => m.id === assistantMsgId);
									const finalEmotionLabel = msg?.emotionLabel;
									const finalMoodScore = msg?.moodScore;
									if (data.assistantMessageId) {
										updateMessage({ id: data.assistantMessageId, persisted: true });
									}

									const conv = this.conversations.find((c) => c.id === conversationId);
									if (conv) {
										conv.lastEmotionLabel = finalEmotionLabel;
										conv.lastMoodScore = finalMoodScore;
										conv.updatedAt = new SvelteDate().toISOString();
									}
									uiStore.setActivity('idle');
								} else if (data.type === 'error') {
									this.error = data.error?.message || 'MOONDAY could not complete this reply.';
									uiStore.setActivity('idle');
									return;
								}
							} catch {
								console.error('Error parsing SSE line:');
							}
						}
					}
				}

				tokenBatcher.flushNow();

				if (buffer && buffer.startsWith('data: ')) {
					const jsonStr = buffer.slice(6);
					try {
						const data = JSON.parse(jsonStr);
						if (data.type === 'token') {
							const msgs = this.messages[conversationId] || [];
							const msg = msgs.find((m) => m.id === assistantMsgId);
							const currentContent = msg ? msg.content : '';
							updateMessage({ content: currentContent + data.content });
						}
					} catch {
						// Ignore
					}
				}
			} finally {
				tokenBatcher.flushNow();
				// Flushing applies buffered text, which re-arms 'speaking'; the stream is over either way.
				uiStore.setActivity('idle');
				reader.releaseLock();
				this.isStreaming = false;
			}
		} catch (err) {
			uiStore.setActivity('idle');
			console.error('Error during edit message streaming:', err);
			const errorMessage = err instanceof Error ? err.message : 'Streaming interrupted.';
			if (errorMessage === 'Message to edit not found') {
				// This can occur for conversations retained in localStorage before server IDs
				// were introduced. Do not leave the user with a truncated local transcript.
				this.messages[conversationId] = currentMsgs;
				await this.hydrateFromServer();
				this.error =
					'This older local message is no longer available to edit. Your saved conversation was refreshed.';
			} else {
				this.error = errorMessage;
			}
			this.isStreaming = false;
			this.isThinking = false;
		} finally {
			this.isThinking = false;
			this.saveToLocalStorage();
		}
	}

	async rerollLastMessage() {
		if (this.isStreaming || this.isThinking || this.isRerolling) return;
		if (!this.activeId) return;

		const currentMsgs = this.messages[this.activeId] || [];
		if (currentMsgs.length === 0) return;

		// Find the last assistant message in the current conversation.
		let assistantMsgIdx = -1;
		for (let i = currentMsgs.length - 1; i >= 0; i--) {
			if (currentMsgs[i].role === 'assistant') {
				assistantMsgIdx = i;
				break;
			}
		}

		if (assistantMsgIdx === -1) return;
		const assistantMsg = currentMsgs[assistantMsgIdx];
		const conversationId = this.activeId;

		// Find the user message before that assistant message.
		let userMsg: ChatMessage | null = null;
		for (let i = assistantMsgIdx - 1; i >= 0; i--) {
			if (currentMsgs[i].role === 'user') {
				userMsg = currentMsgs[i];
				break;
			}
		}

		if (!userMsg) return;

		this.isRerolling = true;
		this.isThinking = true;
		this.error = null;

		uiStore.setActivity('thinking');

		try {
			// Call api route /api/chat
			const response = await fetch('/api/chat', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					conversationId,
					message: userMsg.content,
					characterId: characterStore.activeId,
					provider: settingsStore.provider,
					language: settingsStore.responseLanguage,
					stream: true,
					reroll: true,
					enableWebSearch: this.isWebSearchEnabled,
					enableMemoryExtraction: settingsStore.memoryExtractionEnabled
				})
			});

			if (!response.ok) {
				throw new Error(await this.getResponseError(response));
			}

			const reader = response.body?.getReader();
			if (!reader) {
				throw new Error('Response body is not readable');
			}

			this.isStreaming = true;
			this.isThinking = false;

			// Reset the content of the assistant message
			const assistantMsgId = assistantMsg.id;

			const updateMessage = (updates: Partial<ChatMessage>) => {
				const msgs = this.messages[conversationId] || [];
				const idx = msgs.findIndex((m) => m.id === assistantMsgId);
				if (idx !== -1) {
					msgs[idx] = {
						...msgs[idx],
						...updates
					};
					this.messages[conversationId] = [...msgs];
				}
			};

			updateMessage({
				content: '',
				emotionLabel: undefined,
				moodScore: undefined,
				emotionConfidence: undefined
			});

			const tokenBatcher = withMouthPulse((text) => {
				const msgs = this.messages[conversationId] || [];
				const msg = msgs.find((m) => m.id === assistantMsgId);
				const updates: Partial<ChatMessage> = { content: (msg ? msg.content : '') + text };
				if (msg?.status) {
					updates.status = undefined;
				}
				updateMessage(updates);
			});

			const decoder = new TextDecoder();
			let buffer = '';

			try {
				while (true) {
					const { done, value } = await reader.read();
					if (done) {
						uiStore.setActivity('idle');
						break;
					}

					buffer += decoder.decode(value, { stream: true });
					const lines = buffer.split('\n');
					buffer = lines.pop() || '';

					for (const line of lines) {
						const trimmed = line.trim();
						if (!trimmed) continue;

						if (trimmed.startsWith('data: ')) {
							const jsonStr = trimmed.slice(6);
							try {
								const data = JSON.parse(jsonStr);
								if (data.type === 'start') {
									applyStartEmotion(data, updateMessage);
								} else if (data.type === 'status') {
									updateMessage({ status: data.message });
									// Re-arm the auto-idle so long tool calls keep the moon thinking.
									uiStore.setActivity('thinking');
								} else if (data.type === 'token') {
									tokenBatcher.push(data.content);
								} else if (data.type === 'done') {
									tokenBatcher.flushNow();
									const msgs = this.messages[conversationId] || [];
									const msg = msgs.find((m) => m.id === assistantMsgId);
									const finalEmotionLabel = msg?.emotionLabel;
									const finalMoodScore = msg?.moodScore;
									if (data.assistantMessageId) {
										updateMessage({ id: data.assistantMessageId, persisted: true });
									}

									const conv = this.conversations.find((c) => c.id === conversationId);
									if (conv) {
										conv.lastEmotionLabel = finalEmotionLabel;
										conv.lastMoodScore = finalMoodScore;
										conv.updatedAt = new SvelteDate().toISOString();
									}
									uiStore.setActivity('idle');
								} else if (data.type === 'error') {
									this.error = data.error?.message || 'MOONDAY could not complete this reply.';
									uiStore.setActivity('idle');
									return;
								}
							} catch {
								console.error('Error parsing SSE line:');
							}
						}
					}
				}

				tokenBatcher.flushNow();

				if (buffer && buffer.startsWith('data: ')) {
					const jsonStr = buffer.slice(6);
					try {
						const data = JSON.parse(jsonStr);
						if (data.type === 'token') {
							const msgs = this.messages[conversationId] || [];
							const msg = msgs.find((m) => m.id === assistantMsgId);
							const currentContent = msg ? msg.content : '';
							updateMessage({ content: currentContent + data.content });
						}
					} catch {
						// Ignore
					}
				}
			} finally {
				tokenBatcher.flushNow();
				// Flushing applies buffered text, which re-arms 'speaking'; the stream is over either way.
				uiStore.setActivity('idle');
				reader.releaseLock();
				this.isStreaming = false;
			}
		} catch (err) {
			uiStore.setActivity('idle');
			console.error('Reroll API error:', err);
			this.error = err instanceof Error ? err.message : 'Streaming interrupted.';
		} finally {
			this.isThinking = false;
			this.isRerolling = false;
			this.saveToLocalStorage();
		}
	}
}

export const chatStore = new ChatStore();

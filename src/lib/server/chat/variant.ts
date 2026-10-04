import { aiRouter } from '$lib/server/ai/router';
import type {
	AIProviderName,
	ChatMessage,
	ChatStreamChunk,
	GenerateChatResult
} from '$lib/server/ai/types';
import type { ExecutionContext } from '$lib/server/capabilities';
import { getConfig } from '$lib/server/config';
import { refreshConversationSummary } from '$lib/server/conversations/summary';
import { extractMemories } from '$lib/server/memory/extract';
import type { ExtractedMemory } from '$lib/server/memory/types';
import { logError } from '$lib/server/logging';
import { toStoredConfidence } from '$lib/server/emotion/confidence';
import {
	closeAsyncIterator,
	generateAndPersistConversationTitle,
	isChatTurnCancelled,
	nextWithCancellation,
	persistCompletedAssistantTurn,
	throwIfCancelled
} from './lifecycle';
import { classifyChatTurnError, type ChatTurnError, type ChatTurnSafety } from './turn';

export type ChatVariantEvent =
	| {
			type: 'start';
			conversationId: string;
			conversationTitle: string | null;
			userMessageId: string;
			emotion: { primaryEmotion: string; moodScore: number; confidence?: number };
			usedMemories: Array<{ id: string; title: string; type: string }>;
			safety?: ChatTurnSafety;
	  }
	| { type: 'token'; content: string }
	| { type: 'status'; message: string }
	| {
			type: 'done';
			conversationId: string;
			conversationTitle: string | null;
			assistantMessageId: string;
			userMessageId: string;
			provider: AIProviderName;
			model: string;
			pendingMemories: ExtractedMemory[];
	  }
	| { type: 'error'; error: ChatTurnError };

export type ChatVariantOptions = {
	conversationId: string;
	conversationTitle: string | null;
	userMessageId: string;
	userMessage: string;
	emotion: {
		primaryEmotion: string;
		moodScore: number;
		confidence?: number;
		shouldStoreMemory: boolean;
	};
	usedMemories: Array<{ id: string; title: string; type: string }>;
	/** Crisis flag computed by the route (guidance is already in `chatMessages`). */
	safety?: ChatTurnSafety;
	chatMessages: ChatMessage[];
	historyRecords: Array<{
		role: 'system' | 'user' | 'assistant';
		content: string;
	}>;
	provider?: AIProviderName;
	model?: string;
	temperature: number;
	stream: boolean;
	enableWebSearch: boolean;
	executionContext: ExecutionContext;
	reroll: boolean;
	shouldGenerateConversationTitle: boolean;
	memoryExtractionEnabled: boolean;
	enableMemoryExtraction?: boolean;
	doNotRemember?: boolean;
	/** Whether the request includes model-only images, video, or URL context. */
	transientContext: boolean;
	signal: AbortSignal;
};

function isProviderChunk(value: ChatStreamChunk): value is Exclude<ChatStreamChunk, string> {
	return typeof value === 'object' && value !== null;
}

/**
 * Runs the Web-only edit/reroll/multimodal branch after route preparation. The
 * route owns HTTP validation and payload assembly; this service owns provider
 * streaming, completion persistence, post-processing, and terminal events.
 */
export async function* runChatVariant(
	options: ChatVariantOptions
): AsyncGenerator<ChatVariantEvent, void, unknown> {
	const {
		conversationId,
		conversationTitle: initialConversationTitle,
		userMessageId,
		userMessage,
		emotion,
		usedMemories,
		safety,
		chatMessages,
		historyRecords,
		provider: requestedProvider,
		model: requestedModel,
		temperature,
		stream,
		enableWebSearch,
		executionContext,
		reroll,
		shouldGenerateConversationTitle,
		memoryExtractionEnabled,
		enableMemoryExtraction,
		doNotRemember,
		transientContext,
		signal
	} = options;
	let phase: 'prestart' | 'streaming' | 'terminal' = 'prestart';

	const emit = (event: ChatVariantEvent): ChatVariantEvent => {
		if (phase === 'terminal') throw new Error('Chat variant emitted an event after termination');
		if (event.type === 'start') {
			if (phase !== 'prestart') throw new Error('Chat variant emitted start out of order');
			phase = 'streaming';
		} else if (event.type === 'token' || event.type === 'status') {
			if (phase !== 'streaming') throw new Error('Chat variant emitted stream data before start');
		} else if (event.type === 'done') {
			if (phase !== 'streaming') throw new Error('Chat variant completed before start');
			phase = 'terminal';
		} else {
			phase = 'terminal';
		}
		return event;
	};

	try {
		throwIfCancelled(signal);
		yield emit({
			type: 'start',
			conversationId,
			conversationTitle: initialConversationTitle,
			userMessageId,
			emotion: {
				primaryEmotion: emotion.primaryEmotion,
				moodScore: emotion.moodScore,
				confidence: emotion.confidence
			},
			usedMemories,
			...(safety ? { safety } : {})
		});
		throwIfCancelled(signal);

		let fullContent = '';
		let finalResult: GenerateChatResult | undefined;

		if (stream) {
			const streamResult = await aiRouter.generateChat('daily_chat', {
				messages: chatMessages,
				provider: requestedProvider,
				model: requestedModel,
				stream: true,
				temperature,
				enableWebSearch,
				executionContext,
				signal
			});
			const iterator = streamResult[Symbol.asyncIterator]();
			let streamCompleted = false;

			try {
				while (true) {
					const { done, value } = await nextWithCancellation(iterator, signal);
					if (done) {
						finalResult = value;
						streamCompleted = true;
						break;
					}

					if (isProviderChunk(value)) {
						if (value.type === 'status') {
							yield emit({ type: 'status', message: value.message });
							continue;
						}
						const chunk = value.content || '';
						fullContent += chunk;
						yield emit({ type: 'token', content: chunk });
						continue;
					}

					fullContent += value;
					yield emit({ type: 'token', content: value });
				}
			} finally {
				if (!streamCompleted) closeAsyncIterator(iterator);
			}
		} else {
			const result = await aiRouter.generateChat('daily_chat', {
				messages: chatMessages,
				provider: requestedProvider,
				model: requestedModel,
				stream: false,
				temperature,
				enableWebSearch,
				executionContext,
				signal
			});
			throwIfCancelled(signal);
			finalResult = result;
			fullContent = result.content;
			if (fullContent) yield emit({ type: 'token', content: fullContent });
		}

		throwIfCancelled(signal);
		const routed = aiRouter.route('daily_chat');
		const providerVal = finalResult?.provider || requestedProvider || routed.provider;
		const modelVal =
			finalResult?.model ||
			requestedModel ||
			(providerVal === routed.provider
				? routed.model
				: getConfig().ai.providers[providerVal].model);

		const assistantMessage = await persistCompletedAssistantTurn({
			conversationId,
			content: fullContent,
			provider: providerVal,
			model: modelVal,
			inputTokens: finalResult?.inputTokens,
			outputTokens: finalResult?.outputTokens,
			latencyMs: finalResult?.latencyMs,
			emotionLabel: emotion.primaryEmotion,
			moodScore: emotion.moodScore,
			emotionConfidence: toStoredConfidence(emotion.confidence),
			replaceLastAssistant: reroll,
			signal
		});

		let conversationTitle = initialConversationTitle;
		if (shouldGenerateConversationTitle) {
			conversationTitle = await generateAndPersistConversationTitle(
				conversationId,
				userMessage,
				fullContent,
				signal
			);
		}

		throwIfCancelled(signal);
		try {
			await refreshConversationSummary(conversationId);
		} catch (error) {
			if (signal.aborted) throw error;
			logError('chat.variant_summary_refresh_error', error, {
				route: 'chat',
				operation: 'refresh_variant_summary'
			});
		}

		let pendingMemories: ExtractedMemory[] = [];
		if (
			enableMemoryExtraction !== false &&
			memoryExtractionEnabled &&
			doNotRemember !== true &&
			!transientContext &&
			emotion.shouldStoreMemory
		) {
			try {
				throwIfCancelled(signal);
				pendingMemories = await extractMemories(userMessage, historyRecords);
			} catch (error) {
				if (signal.aborted) throw error;
				logError('chat.variant_memory_extraction_failed', error, {
					route: 'chat',
					operation: 'extract_variant_memory'
				});
			}
		}

		yield emit({
			type: 'done',
			conversationId,
			conversationTitle,
			assistantMessageId: assistantMessage.id,
			userMessageId,
			provider: providerVal,
			model: modelVal,
			pendingMemories
		});
	} catch (error) {
		if (isChatTurnCancelled(error, signal)) return;
		const normalized = classifyChatTurnError(error);
		logError('chat.variant_failed', error, {
			route: 'chat',
			operation: 'run_variant',
			code: normalized.code
		});
		yield emit({ type: 'error', error: normalized });
	}
}

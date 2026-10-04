import { and, desc, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { aiProviderLogs, conversations, messages } from '$lib/server/db/schema';
import { aiRouter } from '$lib/server/ai/router';
import type { AIProviderName, ChatStreamChunk, GenerateChatResult } from '$lib/server/ai/types';
import {
	conversationTitleFromMessage,
	conversationTitlePrompt,
	isAutomaticConversationTitle,
	normalizeGeneratedConversationTitle
} from '$lib/server/conversations/title';
import { logError } from '$lib/server/logging';

export type ProviderStream = AsyncGenerator<ChatStreamChunk, GenerateChatResult, unknown>;

export class ChatTurnCancelled extends Error {
	constructor() {
		super('Chat turn cancelled');
		this.name = 'ChatTurnCancelled';
	}
}

export function isChatTurnCancelled(error: unknown, signal?: AbortSignal) {
	return error instanceof ChatTurnCancelled || Boolean(signal?.aborted);
}

export function throwIfCancelled(signal?: AbortSignal) {
	if (signal?.aborted) throw new ChatTurnCancelled();
}

/** Close an async iterator without allowing cleanup failures to become turn errors. */
export function closeAsyncIterator<T, R>(iterator?: AsyncGenerator<T, R, unknown>) {
	if (!iterator) return;
	try {
		const cleanup = iterator.return?.(undefined as never);
		if (cleanup) void cleanup.catch(() => undefined);
	} catch {
		// Provider cleanup is best effort. It must never create a second terminal event.
	}
}

/**
 * Race provider reads against transport cancellation. Providers receive the same
 * signal, but this boundary also protects transports when an implementation is
 * slow to settle an underlying reader.
 */
export async function nextWithCancellation<T, R>(
	iterator: AsyncGenerator<T, R, unknown>,
	signal?: AbortSignal
): Promise<IteratorResult<T, R>> {
	throwIfCancelled(signal);
	if (!signal) return iterator.next();

	let removeAbortListener: () => void = () => {};
	const cancellation = new Promise<never>((_, reject) => {
		const onAbort = () => {
			closeAsyncIterator(iterator);
			reject(new ChatTurnCancelled());
		};
		signal.addEventListener('abort', onAbort, { once: true });
		removeAbortListener = () => signal.removeEventListener('abort', onAbort);
	});

	try {
		return await Promise.race([iterator.next(), cancellation]);
	} finally {
		removeAbortListener();
	}
}

export interface RequestAbortScope {
	signal: AbortSignal;
	cancel: () => void;
	dispose: () => void;
	isCancelled: () => boolean;
}

/**
 * Binds a request's transport signal before application preparation begins.
 * The scope is transport-neutral so the same lifecycle can be used by Web and
 * non-HTTP adapters.
 */
export function createRequestAbortScope(parentSignal: AbortSignal): RequestAbortScope {
	const controller = new AbortController();
	let cancelled = false;
	let disposed = false;

	const cancel = () => {
		if (cancelled) return;
		cancelled = true;
		controller.abort();
	};
	const dispose = () => {
		if (disposed) return;
		disposed = true;
		parentSignal.removeEventListener('abort', cancel);
	};

	if (parentSignal.aborted) cancel();
	else parentSignal.addEventListener('abort', cancel, { once: true });

	return {
		signal: controller.signal,
		cancel,
		dispose,
		isCancelled: () => cancelled
	};
}

export type CompletedAssistantTurnOptions = {
	conversationId: string;
	content: string;
	provider: AIProviderName;
	model: string;
	inputTokens?: number;
	outputTokens?: number;
	latencyMs?: number;
	emotionLabel: string | null;
	moodScore: number | null;
	/** Normalised classifier confidence for the responded-to user message. */
	emotionConfidence?: number | null;
	/** Reroll replacement is performed only after a new response is complete. */
	replaceLastAssistant?: boolean;
	signal?: AbortSignal;
};

/**
 * Commits the provider log and complete assistant message at one boundary.
 * Reroll replacement is included in that same transaction, so a failed or
 * cancelled completion cannot leave a log without a response or delete the
 * previous response without replacing it.
 */
export async function persistCompletedAssistantTurn({
	conversationId,
	content,
	provider,
	model,
	inputTokens,
	outputTokens,
	latencyMs,
	emotionLabel,
	moodScore,
	emotionConfidence = null,
	replaceLastAssistant = false,
	signal
}: CompletedAssistantTurnOptions) {
	return db.transaction(async (tx) => {
		throwIfCancelled(signal);

		if (replaceLastAssistant) {
			const [lastAssistantMessage] = await tx
				.select({ id: messages.id })
				.from(messages)
				.where(and(eq(messages.conversationId, conversationId), eq(messages.role, 'assistant')))
				.orderBy(desc(messages.createdAt))
				.limit(1);

			if (lastAssistantMessage) {
				await tx.delete(messages).where(eq(messages.id, lastAssistantMessage.id));
			}
		}

		const [assistantMessage] = await tx
			.insert(messages)
			.values({
				conversationId,
				role: 'assistant',
				content,
				provider,
				model,
				emotionLabel,
				moodScore,
				emotionConfidence
			})
			.returning({ id: messages.id });
		throwIfCancelled(signal);

		await tx.insert(aiProviderLogs).values({
			provider,
			model,
			inputTokens: inputTokens ?? null,
			outputTokens: outputTokens ?? null,
			latencyMs: latencyMs ?? null,
			requestType: 'daily_chat'
		});
		throwIfCancelled(signal);

		await tx
			.update(conversations)
			.set({
				lastEmotionLabel: emotionLabel,
				lastMoodScore: moodScore,
				updatedAt: new Date()
			})
			.where(eq(conversations.id, conversationId));
		throwIfCancelled(signal);

		return assistantMessage;
	});
}

export async function generateAndPersistConversationTitle(
	conversationId: string,
	userMessage: string,
	assistantMessage: string,
	signal?: AbortSignal
) {
	throwIfCancelled(signal);
	const fallbackTitle = conversationTitleFromMessage(userMessage);
	let title = fallbackTitle;

	try {
		const result = await aiRouter.generateChat('conversation_title', {
			messages: [
				{
					role: 'system',
					content:
						'You create short, accurate conversation titles. Follow the requested format exactly.'
				},
				{ role: 'user', content: conversationTitlePrompt(userMessage, assistantMessage) }
			],
			stream: false,
			temperature: 0.2,
			maxTokens: 32,
			signal
		});
		throwIfCancelled(signal);
		title = normalizeGeneratedConversationTitle(result.content, userMessage);

		try {
			await db.insert(aiProviderLogs).values({
				provider: result.provider,
				model: result.model,
				inputTokens: result.inputTokens ?? null,
				outputTokens: result.outputTokens ?? null,
				latencyMs: result.latencyMs ?? null,
				requestType: 'conversation_title'
			});
		} catch (error) {
			logError('chat.title_provider_log_error', error, {
				route: 'chat',
				operation: 'persist_title_provider_log'
			});
		}
	} catch (titleError) {
		if (signal?.aborted) throw titleError;
		logError('chat.title_generation_error', titleError, {
			route: 'chat',
			operation: 'generate_title'
		});
	}

	try {
		throwIfCancelled(signal);
		await db
			.update(conversations)
			.set({ title, updatedAt: new Date() })
			.where(eq(conversations.id, conversationId));
		return title;
	} catch (persistError) {
		if (signal?.aborted) throw persistError;
		logError('chat.title_persist_error', persistError, {
			route: 'chat',
			operation: 'persist_title'
		});
		return null;
	}
}

export { isAutomaticConversationTitle };

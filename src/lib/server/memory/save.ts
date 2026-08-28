import { db } from '../db';
import {
	memories,
	memoryEmbeddings,
	conversations,
	moodLogs,
	dailyReflections
} from '../db/schema';
import { embeddingService } from '../ai/embeddings';
import type { ExtractedMemory } from './types';
import { isSensitiveContent } from './extract';
import { eq } from 'drizzle-orm';
import { searchMemories, getMemoriesByUserId } from '../db/queries/memories';
import { logError, logInfo, logWarn } from '../logging';
import { promiseWithTimeout } from '../ai/timeout';
import { DEFAULT_SEMANTIC_RETRIEVAL_TIMEOUT_MS } from './retrieve';

export async function saveMemory(
	userId: string,
	extracted: ExtractedMemory,
	sourceConversationId?: string,
	sourceMessageId?: string
): Promise<string | null> {
	// 1. Enforce confidence score threshold >= 0.7 for saving memories
	if (extracted.confidence < 0.7) {
		logInfo('memory.rejected', { operation: 'save', code: 'confidence_threshold' });
		return null;
	}

	// 2. Filter out sensitive data (passwords, credentials, API tokens, medical information, private keys)
	if (isSensitiveContent(extracted.content) || isSensitiveContent(extracted.title)) {
		logInfo('memory.rejected', { operation: 'save', code: 'sensitive_content' });
		return null;
	}

	// 3. Prevent Duplicate Memories: Implement checks using exact text matching
	try {
		const existing = await getMemoriesByUserId(userId);
		const normalizedContent = extracted.content.toLowerCase().trim();
		const isExactDuplicate = existing.some(
			(m) => m.content.toLowerCase().trim() === normalizedContent
		);

		if (isExactDuplicate) {
			logInfo('memory.rejected', { operation: 'save', code: 'exact_duplicate' });
			return null;
		}
	} catch (error) {
		logError('memory.duplicate_check_failed', error, { operation: 'exact' });
	}

	// 4. Generate an embedding when the local inference service is available.
	// Metadata persistence remains useful without vector search; retrieval has a
	// deterministic lexical fallback for this degraded mode.
	let embedding: number[] | undefined;
	try {
		const embeddingText = `${extracted.title}: ${extracted.content}`;
		embedding = await promiseWithTimeout(
			embeddingService.getEmbedding(embeddingText),
			DEFAULT_SEMANTIC_RETRIEVAL_TIMEOUT_MS,
			'Memory embedding generation timed out.'
		);
	} catch {
		logWarn('memory.embedding_unavailable', { operation: 'save' });
	}

	// 5. Prevent Duplicate Memories: Implement checks using cosine similarity (via pgvector semantic search)
	if (embedding) {
		try {
			const similar = await searchMemories(userId, embedding, 1);
			if (similar.length > 0 && similar[0].similarity >= 0.9) {
				logInfo('memory.rejected', { operation: 'save', code: 'semantic_duplicate' });
				return null;
			}
		} catch {
			logWarn('memory.semantic_duplicate_check_unavailable', { operation: 'save' });
		}
	}

	// 6. Insert memory metadata
	const [insertedMemory] = await db
		.insert(memories)
		.values({
			userId,
			type: extracted.type,
			title: extracted.title,
			content: extracted.content,
			importance: extracted.importance,
			confidence: extracted.confidence,
			sourceConversationId: sourceConversationId || null,
			sourceMessageId: sourceMessageId || null,
			isSensitive: false
		})
		.returning();

	if (!insertedMemory) {
		throw new Error('Failed to insert memory');
	}

	// 7. Store embedding
	if (embedding) {
		try {
			await db.insert(memoryEmbeddings).values({
				memoryId: insertedMemory.id,
				embedding
			});
		} catch {
			logWarn('memory.embedding_persist_failed', { operation: 'save' });
		}
	}

	return insertedMemory.id;
}

/**
 * Deletes a single memory by its ID.
 */
export async function deleteMemory(memoryId: string): Promise<void> {
	await db.delete(memories).where(eq(memories.id, memoryId));
}

/**
 * Wipes all cached profiles, chats, reflections, memories, and mood logs stored locally for the user.
 */
export async function clearAllLocalData(userId: string): Promise<void> {
	await db.transaction(async (tx) => {
		// Delete daily reflections
		await tx.delete(dailyReflections).where(eq(dailyReflections.userId, userId));
		// Delete mood logs
		await tx.delete(moodLogs).where(eq(moodLogs.userId, userId));
		// Delete memories (memoryEmbeddings will cascade delete because of foreign key constraint)
		await tx.delete(memories).where(eq(memories.userId, userId));
		// Delete conversations (messages will cascade delete because of foreign key constraint)
		await tx.delete(conversations).where(eq(conversations.userId, userId));
	});
}

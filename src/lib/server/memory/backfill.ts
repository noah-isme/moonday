import { isNull, eq } from 'drizzle-orm';
import { embeddingService } from '../ai/embeddings';
import { db } from '../db';
import { memories, memoryEmbeddings } from '../db/schema';
import { logWarn } from '../logging';

export type MemoryEmbeddingBackfillResult = Readonly<{
	scanned: number;
	embedded: number;
	failed: number;
}>;

/**
 * Adds missing vector rows for metadata-only memories. This is deliberately an
 * explicit maintenance operation; ordinary chat never performs unbounded
 * embedding work or changes a user's stored memories in the background.
 */
export async function backfillMissingMemoryEmbeddings(
	limit = 100
): Promise<MemoryEmbeddingBackfillResult> {
	if (!Number.isSafeInteger(limit) || limit < 1) {
		throw new RangeError('Backfill limit must be an integer greater than zero.');
	}

	const missing = await db
		.select({
			memoryId: memories.id,
			title: memories.title,
			content: memories.content
		})
		.from(memories)
		.leftJoin(memoryEmbeddings, eq(memories.id, memoryEmbeddings.memoryId))
		.where(isNull(memoryEmbeddings.id))
		.limit(limit);

	let embedded = 0;
	let failed = 0;
	for (const memory of missing) {
		try {
			const embedding = await embeddingService.getEmbedding(`${memory.title}: ${memory.content}`);
			await db.insert(memoryEmbeddings).values({ memoryId: memory.memoryId, embedding });
			embedded += 1;
		} catch {
			failed += 1;
			logWarn('memory.embedding_backfill_failed', { operation: 'backfill' });
		}
	}

	return { scanned: missing.length, embedded, failed };
}

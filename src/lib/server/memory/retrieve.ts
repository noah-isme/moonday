import { embeddingService } from '../ai/embeddings';
import {
	getMemoriesByUserId,
	markMemoriesReferenced,
	searchMemories
} from '../db/queries/memories';
import { rankAndFilterMemories } from './rank';
import { rankLexically } from '../ai/lexical';
import { promiseWithTimeout } from '../ai/timeout';
import { logError, logWarn } from '../logging';

export type RetrievedMemory = {
	id: string;
	title: string;
	content: string;
	type: string;
};

/** A cold local embedding model must not block an otherwise usable chat turn. */
export const DEFAULT_SEMANTIC_RETRIEVAL_TIMEOUT_MS = 1_000;

export async function retrieveRelevantMemories(
	userId: string,
	queryText: string,
	limit = 3,
	similarityThreshold = 0.5
): Promise<RetrievedMemory[]> {
	let semanticFailure: unknown;
	try {
		const queryEmbedding = await promiseWithTimeout(
			embeddingService.getEmbedding(queryText),
			DEFAULT_SEMANTIC_RETRIEVAL_TIMEOUT_MS,
			'Semantic memory retrieval timed out.'
		);
		const rawMemories = await searchMemories(userId, queryEmbedding, 20);
		const ranked = rankAndFilterMemories(rawMemories, {
			limit,
			// Sensitive memories require an explicit memory-review flow; they are never
			// inserted into ordinary chat context automatically.
			includeSensitive: false
		}).filter((memory) => memory.similarity >= similarityThreshold);
		const selected = ranked
			.slice(0, limit)
			.map(({ id, title, content, type }) => ({ id, title, content, type }));
		await markMemoriesReferenced(selected.map((memory) => memory.id));
		if (selected.length > 0) return selected;
	} catch (error) {
		semanticFailure = error;
		logWarn('memory.semantic_retrieval_unavailable', { operation: 'retrieve' });
	}

	// Metadata-only memories remain useful when local embedding inference or
	// pgvector is unavailable. Lexical ranking is deterministic and never
	// bypasses the sensitive-memory exclusion used by semantic ranking.
	try {
		const candidates = await getMemoriesByUserId(userId);
		const ranked = rankLexically(
			queryText,
			candidates.filter((memory) => !memory.isSensitive),
			Math.max(limit, 20)
		).filter((memory) => memory.lexicalScore >= similarityThreshold);
		const selected = ranked
			.slice(0, limit)
			.map(({ id, title, content, type }) => ({ id, title, content, type }));
		await markMemoriesReferenced(selected.map((memory) => memory.id));
		return selected;
	} catch (fallbackError) {
		logError('memory.retrieval_failed', fallbackError, {
			operation: 'retrieve',
			code: semanticFailure ? 'semantic_and_lexical_failed' : 'lexical_failed'
		});
		return [];
	}
}

export async function retrieveMemories(
	userId: string,
	queryText: string,
	limit = 5,
	similarityThreshold = 0.5
): Promise<string> {
	const memories = await retrieveRelevantMemories(userId, queryText, limit, similarityThreshold);
	if (memories.length === 0) return '';
	return `Relevant memories:\n${memories.map((memory) => `- [${memory.type}] ${memory.content}`).join('\n')}`;
}

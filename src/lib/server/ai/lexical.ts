export type LexicalCandidate = Readonly<{
	title: string;
	content: string;
}>;

export type LexicalRanked<T extends LexicalCandidate> = T & Readonly<{ lexicalScore: number }>;

function tokens(text: string): Set<string> {
	return new Set(
		text
			.toLocaleLowerCase('en-US')
			.normalize('NFKC')
			.split(/[^\p{L}\p{N}]+/u)
			.filter((token) => token.length > 1)
	);
}

/** Deterministic token-overlap score used when semantic retrieval is unavailable. */
export function lexicalScore(query: string, candidate: LexicalCandidate): number {
	const queryTokens = tokens(query);
	if (queryTokens.size === 0) return 0;
	const candidateTokens = tokens(`${candidate.title} ${candidate.content}`);
	let overlap = 0;
	for (const token of queryTokens) if (candidateTokens.has(token)) overlap += 1;
	return overlap / queryTokens.size;
}

/** Stable, side-effect-free lexical ordering with original-order tie breaking. */
export function rankLexically<T extends LexicalCandidate>(
	query: string,
	candidates: readonly T[],
	limit = candidates.length
): LexicalRanked<T>[] {
	return candidates
		.map((candidate, index) => ({
			...candidate,
			lexicalScore: lexicalScore(query, candidate),
			index
		}))
		.sort((left, right) => right.lexicalScore - left.lexicalScore || left.index - right.index)
		.slice(0, Math.max(0, limit))
		.map(({ index: _index, ...candidate }) => {
			void _index;
			return candidate as LexicalRanked<T>;
		});
}

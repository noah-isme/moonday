import { describe, expect, it } from 'vitest';
import { lexicalScore, rankLexically } from './lexical';

const candidates = [
	{ title: 'Tea preference', content: 'The user likes green tea.' },
	{ title: 'Coffee preference', content: 'The user dislikes coffee.' },
	{ title: 'Project', content: 'The user is building a moon companion.' }
] as const;

describe('deterministic lexical retrieval fallback', () => {
	it('scores shared normalized tokens predictably', () => {
		expect(lexicalScore('green tea', candidates[0])).toBe(1);
		expect(lexicalScore('green tea', candidates[1])).toBe(0);
		expect(lexicalScore('   ', candidates[0])).toBe(0);
	});

	it('orders equal-score candidates by their original order', () => {
		const result = rankLexically('user', candidates);

		expect(result.map((candidate) => candidate.title)).toEqual([
			'Tea preference',
			'Coffee preference',
			'Project'
		]);
	});

	it('does not mutate the input candidates', () => {
		const input = [...candidates];
		rankLexically('tea', input);
		expect(input).toEqual(candidates);
	});
});

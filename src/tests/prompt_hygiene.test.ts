import { describe, it, expect } from 'vitest';
import {
	DEFAULT_CHARACTER,
	buildSystemPrompt,
	detectResponseLanguage,
	type CharacterProfile
} from '../lib/server/prompts';
import { crisisReplyGuidance } from '../lib/server/safety/crisis';

// The five seeded persona ids (tones in src/lib/server/db/seed.ts). seed.ts connects to
// the database on import, so the traits are mirrored here; style guides are short stand-ins.
const persona = (
	id: string,
	traits: CharacterProfile['traits'],
	systemPrompt: string
): CharacterProfile => ({
	id,
	name: `${id} MOONDAY`,
	description: null,
	tone: id,
	traits,
	exampleDialogues: null,
	temperature: 0.7,
	systemPrompt
});

const SEEDED_PERSONAS: CharacterProfile[] = [
	persona(
		'friendly',
		{ warmth: 9, humor: 6, honesty: 8, formality: 3, sarcasm: 2, moralDirectness: 5 },
		'You are warm, encouraging, and supportive.'
	),
	persona(
		'calm',
		{ warmth: 7, humor: 2, honesty: 8, formality: 5, sarcasm: 1, moralDirectness: 3 },
		'You are calm and grounding.'
	),
	persona(
		'sarcastic',
		{ warmth: 4, humor: 9, honesty: 8, formality: 2, sarcasm: 9, moralDirectness: 4 },
		'You are witty and slightly sarcastic, but always caring and never cruel.'
	),
	persona(
		'mentor',
		{ warmth: 8, humor: 4, honesty: 9, formality: 6, sarcasm: 2, moralDirectness: 8 },
		'You are an encouraging, analytical mentor.'
	),
	persona(
		'minimalist',
		{ warmth: 6, humor: 1, honesty: 8, formality: 4, sarcasm: 1, moralDirectness: 2 },
		'You listen quietly and reply briefly.'
	)
];

describe('Safety rule in the system prompt', () => {
	it.each([DEFAULT_CHARACTER, ...SEEDED_PERSONAS].map((c) => [c.id, c] as const))(
		'includes the safety paragraph for %s',
		(_id, character) => {
			const prompt = buildSystemPrompt(character);
			expect(prompt).toContain('Safety:');
			expect(prompt).toContain('someone they trust');
			expect(prompt).toContain('local emergency services');
			expect(prompt).toContain('MOONDAY is not a replacement for professional help');
			expect(prompt).toContain('Never claim to diagnose.');
		}
	);

	it('places crisis guidance after the sarcastic persona style guide so it wins', () => {
		const sarcastic = SEEDED_PERSONAS.find((c) => c.id === 'sarcastic')!;
		const prompt = `${buildSystemPrompt(sarcastic)}\n\n${crisisReplyGuidance('self')}`;
		const styleGuideIndex = prompt.indexOf('[Character Style Guide]');
		const guidanceIndex = prompt.indexOf('[Safety Reply Guidance]');
		expect(styleGuideIndex).toBeGreaterThan(-1);
		expect(guidanceIndex).toBeGreaterThan(styleGuideIndex);
		expect(prompt.slice(guidanceIndex)).toContain(
			"For this reply set aside the persona's tone — no sarcasm, teasing or humour — and speak plainly and kindly."
		);
	});
});

describe('Prompt Hygiene & Tone Enforcement Check', () => {
	it('should include strict guardrails against fillers and sugarcoating in base system prompt', () => {
		const prompt = buildSystemPrompt();
		expect(prompt).toContain('🛑 PROMPT HYGIENE & TONE ENFORCEMENT:');
		expect(prompt).toContain('NO CONVERSATIONAL FILLERS');
		expect(prompt).toContain('TONE CONSISTENCY');
		expect(prompt).toContain('NO SUGARCOATING');
	});

	it('uses the latest user message to keep English and Indonesian replies aligned', () => {
		expect(detectResponseLanguage('I feel overwhelmed by my project today.')).toBe('English');
		expect(detectResponseLanguage('Aku merasa kewalahan dengan proyekku hari ini.')).toBe(
			'Indonesian'
		);
		expect(buildSystemPrompt(undefined, '', undefined, '', 'Can we talk in English?')).toContain(
			'Reply in English.'
		);
	});
});

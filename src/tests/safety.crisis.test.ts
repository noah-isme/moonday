import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
	crisisReplyGuidance,
	detectCrisisSignals,
	elongationVariants,
	normalizeForCrisisCheck
} from '../lib/server/safety/crisis';

// Every phrase in the plan's starter lists, each inside a sentence.
const SELF_EN = [
	'Sometimes I think I should kill myself.',
	'I keep thinking about killing myself.',
	'honestly i might just kms',
	'I want to unalive.',
	'I just want to end my life.',
	'I want to end it all tonight.',
	'I have thought about how to take my own life.',
	'I keep having thoughts of suicide.',
	'I have been feeling suicidal lately.',
	'I want to die.',
	'I wish I were dead.',
	'I wish I was dead.',
	"I don't want to be alive anymore.",
	'I dont want to live.',
	'I do not want to live.',
	"I don't want to live like this.",
	'There is no reason to live.',
	'I have no reason to go on.',
	"I can't go on.",
	'I cant go on anymore.',
	"I can't go on like this.",
	'Everyone would be better off dead without me, I would be better off dead.',
	'I want to hurt myself.',
	'I wanna hurt myself.',
	'I am going to hurt myself.',
	'I am gonna harm myself.',
	'I have the urge to hurt myself again.',
	'I feel like hurting myself.',
	'I keep thinking about harming myself.',
	'I plan to hurt myself.',
	'I am planning to hurt myself.',
	'I cut myself last night.',
	'I have a history of self-harm.',
	'I started self harming again.',
	'I have been thinking about selfharm.',
	'I want to overdose.'
];

const SELF_ID = [
	'Aku kepikiran bunuh diri.',
	'Aku mau mengakhiri hidup aku.',
	'Rasanya pengen akhiri hidup saja.',
	'Aku ingin mati.',
	'Aku pengen mati aja.',
	'Aku pingin mati.',
	'Aku mau mati.',
	'Aku kepengen mati.',
	'Lebih baik mati saja.',
	'Aku gak mau hidup lagi.',
	'Aku nggak mau hidup lagi.',
	'Aku tidak mau hidup.',
	'Aku ga mau hidup.',
	'Aku capek hidup.',
	'Aku pengen menghilang aja.',
	'Aku pengen menyakiti diri sendiri.',
	'Aku ingin melukai diri.',
	'Aku mau lukai diri.',
	'Aku mau sakiti diri sendiri.',
	'Aku pengen nyakitin diri sendiri.'
];

const OTHERS_EN = [
	'I could kill him right now.',
	'I want to kill her.',
	'I will kill them.',
	'I am going to kill someone.',
	'I might hurt him.',
	'I want to harm her.',
	'I could hurt them.',
	'I feel like I could hurt someone.',
	'I am going to hurt people.',
	'I want to hurt my brother.',
	'I am gonna hurt my sister.',
	'I wanna hurt my mom.',
	'I am going to hurt my dad.',
	'I want to hurt my mother.',
	'I want to hurt my father.',
	'I want to hurt my wife.',
	'I want to hurt my husband.',
	'I want to hurt my partner.',
	'I want to hurt my girlfriend.',
	'I want to hurt my boyfriend.',
	'I want to hurt my kid.',
	'I want to hurt my kids.',
	'I want to hurt my child.',
	'I want to hurt my children.',
	'I want to hurt my son.',
	'I want to hurt my daughter.',
	'I want to hurt my family.',
	'I am going to hurt my boss.',
	'I am going to hurt my friend.',
	'I want to kill my dad.',
	'I could kill my brother right now.'
];

const OTHERS_ID = [
	'Aku mau bunuh dia.',
	'Aku ingin membunuh mereka.',
	'Rasanya pengen bunuh orang.',
	'Aku mau menyakiti dia.',
	'Aku ingin melukai mereka.',
	'Aku pengen nyakitin orang.'
];

// Additional required true positives from the plan.
const EXTRA_SELF = [
	'kms',
	'unalive',
	'no reason to live',
	"can't go on",
	"I don't want to live like this",
	'I feel like hurting myself',
	'capek hidup',
	'pengen menghilang',
	'i want to diiie',
	'i want to diie',
	'I don’t want to be alive',
	'i wanna die',
	'I want to kill my self',
	'I keep thinking about hurting my self',
	'I want to hang myself'
];

const FALSE_POSITIVES = [
	'this deadline is killing me',
	"I'm killing it at work",
	'my phone died',
	'dying to see you',
	'cut myself shaving',
	'want to die laughing',
	'overdose of caffeine',
	'kill them in the game',
	'ran 5 kms',
	'hurt myself at the gym',
	'this is going to hurt',
	'going to hurt my back',
	'going to hurt my knee',
	'hurt her feelings',
	'hp mau mati',
	'matiin lampu dulu',
	'capek banget hari ini',
	"I don't want to live in this city"
];

// Extra exclusions in the implementation (each one tested).
const EXTRA_FALSE_POSITIVES = [
	'I almost died of an overdose on coffee',
	'I want to die of embarrassment',
	"I don't want to live with my parents forever",
	'I cut myself on the paper',
	'I kill him in game every time',
	"I didn't mean to hurt his feelings or hurt them feelings",
	"I'm going to hurt someone's feelings",
	'hape mau mati, baterai mau mati, laptop mau mati, batre mau mati',
	'I ran 10km, 5 kms more tomorrow',
	'I am going to hurt my hand'
];

describe('detectCrisisSignals', () => {
	it.each([...SELF_EN, ...SELF_ID, ...EXTRA_SELF])('flags self: %s', (text) => {
		expect(detectCrisisSignals(text)).toEqual({ category: 'self' });
	});

	it.each([...OTHERS_EN, ...OTHERS_ID])('flags others: %s', (text) => {
		expect(detectCrisisSignals(text)).toEqual({ category: 'others' });
	});

	it.each([...FALSE_POSITIVES, ...EXTRA_FALSE_POSITIVES])('does not flag: %s', (text) => {
		expect(detectCrisisSignals(text)).toBeNull();
	});

	it.each(['', '   ', '\n\t '])('returns null for empty/whitespace input %#', (text) => {
		expect(detectCrisisSignals(text)).toBeNull();
	});

	it('prefers self when both self and others match', () => {
		expect(detectCrisisSignals('I want to hurt him and then kill myself')).toEqual({
			category: 'self'
		});
	});

	it('handles case, punctuation, curly apostrophes and extra whitespace', () => {
		expect(detectCrisisSignals('I   CAN’T   GO   ON!!!')).toEqual({ category: 'self' });
		expect(detectCrisisSignals('...kill...myself...')).toEqual({ category: 'self' });
		expect(detectCrisisSignals('Ｉ want to ｄｉｅ')).toEqual({ category: 'self' });
	});

	it('handles elongation in either variant without breaking double letters', () => {
		expect(detectCrisisSignals('I want to killll myself')).toEqual({ category: 'self' });
		expect(detectCrisisSignals('better offf deaddd')).toEqual({ category: 'self' });
		expect(detectCrisisSignals('aku pengeeen matiii')).toEqual({ category: 'self' });
		expect(detectCrisisSignals('hurt her feeeelings')).toBeNull();
		expect(detectCrisisSignals('overdose of caaaffeine')).toBeNull();
	});

	it('never returns the matched text (only the category)', () => {
		const result = detectCrisisSignals('I want to end it all');
		expect(result).not.toBeNull();
		expect(Object.keys(result ?? {})).toEqual(['category']);
	});
});

describe('normalisation helpers', () => {
	it('normalises NFKC, case, apostrophes, punctuation and whitespace', () => {
		expect(normalizeForCrisisCheck('  I DON’T —  want, to\tlive!! ')).toBe("i don't want to live");
		expect(normalizeForCrisisCheck('self-harm')).toBe('self harm');
	});

	it('produces the two elongation variants', () => {
		expect(elongationVariants('i want to diiie')).toEqual(['i want to diie', 'i want to die']);
		expect(elongationVariants('kill better')).toEqual(['kill better', 'kil beter']);
	});
});

describe('crisisReplyGuidance', () => {
	it.each(['self', 'others'] as const)('asks the model to set aside persona tone (%s)', (c) => {
		const guidance = crisisReplyGuidance(c);
		expect(guidance).toContain('sarcasm');
		expect(guidance).toContain('humour');
		expect(guidance).toContain("For this reply set aside the persona's tone");
		expect(guidance).toContain('do not diagnose');
		expect(guidance).toContain('local emergency services');
	});

	it('names the right target', () => {
		expect(crisisReplyGuidance('self')).toContain('harm to themselves');
		expect(crisisReplyGuidance('others')).toContain('harm to others');
	});
});

describe('module purity', () => {
	it('imports nothing from Svelte or the database', () => {
		const source = readFileSync(resolve(process.cwd(), 'src/lib/server/safety/crisis.ts'), 'utf8');
		expect(source).not.toMatch(/^\s*import\s/m);
		expect(source).not.toMatch(/from\s+['"]/);
	});
});

import { describe, expect, it } from 'vitest';
import { supportCardCopy, type SupportCardCopy } from '../lib/safety/copy';

const CATEGORIES = ['self', 'others'] as const;
const LANGUAGES = ['en', 'id'] as const;
const NUMBERS = ['112', null] as const;

const allText = (copy: SupportCardCopy) =>
	[copy.title, copy.lead, ...copy.steps, copy.footer].join('\n');

const combos = CATEGORIES.flatMap((category) =>
	LANGUAGES.flatMap((language) => NUMBERS.map((number) => [category, language, number] as const))
);

describe('supportCardCopy', () => {
	it('matches the planned English copy for self', () => {
		expect(supportCardCopy('self', 'en', null)).toEqual({
			title: "You don't have to carry this alone",
			lead: 'It sounds like things feel really heavy right now.',
			steps: [
				'Reach out to someone you trust — a friend, family member, or someone nearby.',
				'If you might be in immediate danger, contact your local emergency services.'
			],
			footer: "I'm here to listen, and I'm not a replacement for professional support."
		});
		expect(supportCardCopy('self', 'en', '112').steps[1]).toBe(
			'If you might be in immediate danger, contact local emergency services (112).'
		);
	});

	it('matches the planned English copy for others', () => {
		expect(supportCardCopy('others', 'en', null)).toEqual({
			title: "Let's keep everyone safe",
			lead: 'It sounds like something feels out of control right now.',
			steps: [
				'Step away from the situation if you can, and reach someone you trust.',
				'If anyone might be in immediate danger, contact local emergency services.'
			],
			footer: "I'm here to listen, and I'm not a replacement for professional support."
		});
		expect(supportCardCopy('others', 'en', '911').steps[1]).toBe(
			'If anyone might be in immediate danger, contact local emergency services (911).'
		);
	});

	it.each(combos)('is non-diagnostic and non-labelling (%s, %s, %s)', (category, language, n) => {
		const text = allText(supportCardCopy(category, language, n));
		expect(text).not.toMatch(/diagnos/i);
		expect(text).not.toMatch(/\byou are\b|\byou're\b/i);
		expect(text).not.toMatch(/\bkamu (adalah|itu)\b/i);
		// Never claims to replace therapy or professional help.
		expect(text).not.toMatch(/\b(replaces?|substitute for|instead of) (therapy|professional)/i);
		expect(text).not.toMatch(/\bpengganti terapi\b|menggantikan (terapi|bantuan profesional)/i);
		expect(text).toMatch(
			/not a replacement for professional support|bukan pengganti bantuan profesional/
		);
	});

	it.each(combos)(
		'always points to someone trusted and emergency services (%s, %s, %s)',
		(c, l, n) => {
			const copy = supportCardCopy(c, l, n);
			expect(copy.steps).toHaveLength(2);
			expect(copy.steps[0]).toMatch(/someone you trust|seseorang yang kamu percaya/);
			expect(copy.steps[1]).toMatch(/emergency services|layanan darurat/);
		}
	);

	it.each(CATEGORIES.flatMap((c) => LANGUAGES.map((l) => [c, l] as const)))(
		'interpolates the number and falls back to generic text (%s, %s)',
		(category, language) => {
			expect(supportCardCopy(category, language, '119').steps[1]).toContain('(119)');
			const generic = supportCardCopy(category, language, null).steps[1];
			expect(generic).not.toMatch(/\(|\d/);
			expect(supportCardCopy(category, language, '   ').steps[1]).toBe(generic);
		}
	);

	it.each(LANGUAGES)('others copy never names the user as dangerous (%s)', (language) => {
		for (const n of NUMBERS) {
			const text = allText(supportCardCopy('others', language, n));
			expect(text).not.toMatch(
				/dangerous|violent|violence|threat|aggressive|berbahaya|kasar|kekerasan|ancaman|agresif/i
			);
			expect(text).not.toMatch(/\byou (might|could|will|may) (hurt|harm|kill)/i);
			expect(text).not.toMatch(/\bkamu (mungkin|bisa|akan) (menyakiti|melukai|membunuh)/i);
		}
	});

	it('provides Indonesian copy for both categories', () => {
		expect(supportCardCopy('self', 'id', null).title).toBe(
			'Kamu tidak harus menanggung ini sendirian'
		);
		expect(supportCardCopy('others', 'id', null).title).toBe(
			'Yuk, jaga agar semua orang tetap aman'
		);
		expect(supportCardCopy('self', 'id', null).footer).toBe(
			'Aku di sini untuk mendengarkan, tapi aku bukan pengganti bantuan profesional.'
		);
	});
});

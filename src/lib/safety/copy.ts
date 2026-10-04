/**
 * Client-safe copy for the support card shown under a message that the server-side
 * crisis check flagged. Supportive and non-diagnostic: it never labels the user, never
 * claims to replace professional help, and always points to people and local services.
 */

export type SupportCategory = 'self' | 'others';
export type SupportLanguage = 'en' | 'id';

export interface SupportCardCopy {
	title: string;
	lead: string;
	steps: string[];
	footer: string;
}

function cleanNumber(emergencyNumber: string | null): string | null {
	const trimmed = emergencyNumber?.trim();
	return trimmed ? trimmed : null;
}

const FOOTER: Record<SupportLanguage, string> = {
	en: "I'm here to listen, and I'm not a replacement for professional support.",
	id: 'Aku di sini untuk mendengarkan, tapi aku bukan pengganti bantuan profesional.'
};

export function supportCardCopy(
	category: SupportCategory,
	language: SupportLanguage,
	emergencyNumber: string | null
): SupportCardCopy {
	const number = cleanNumber(emergencyNumber);
	const suffix = number ? ` (${number})` : '';

	if (language === 'id') {
		if (category === 'self') {
			return {
				title: 'Kamu tidak harus menanggung ini sendirian',
				lead: 'Sepertinya sekarang semuanya terasa sangat berat.',
				steps: [
					'Coba hubungi seseorang yang kamu percaya — teman, keluarga, atau orang di dekatmu.',
					`Kalau kamu mungkin sedang dalam bahaya saat ini, segera hubungi layanan darurat setempat${suffix}.`
				],
				footer: FOOTER.id
			};
		}
		return {
			title: 'Yuk, jaga agar semua orang tetap aman',
			lead: 'Sepertinya ada sesuatu yang terasa di luar kendali sekarang.',
			steps: [
				'Kalau bisa, menjauhlah sejenak dari situasinya, lalu hubungi seseorang yang kamu percaya.',
				`Kalau ada yang mungkin sedang dalam bahaya saat ini, segera hubungi layanan darurat setempat${suffix}.`
			],
			footer: FOOTER.id
		};
	}

	if (category === 'self') {
		return {
			title: "You don't have to carry this alone",
			lead: 'It sounds like things feel really heavy right now.',
			steps: [
				'Reach out to someone you trust — a friend, family member, or someone nearby.',
				number
					? `If you might be in immediate danger, contact local emergency services (${number}).`
					: 'If you might be in immediate danger, contact your local emergency services.'
			],
			footer: FOOTER.en
		};
	}
	return {
		title: "Let's keep everyone safe",
		lead: 'It sounds like something feels out of control right now.',
		steps: [
			'Step away from the situation if you can, and reach someone you trust.',
			`If anyone might be in immediate danger, contact local emergency services${suffix}.`
		],
		footer: FOOTER.en
	};
}

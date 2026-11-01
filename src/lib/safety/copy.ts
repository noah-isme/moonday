/**
 * Client-safe copy for the support card shown under a message that the server-side
 * crisis check flagged. Supportive and non-diagnostic: it never labels the user, never
 * claims to replace professional help, and always points to people and local services.
 */

export type SupportCategory = 'self' | 'others';
export type SupportLanguage = 'en' | 'id';

export interface SupportLink {
	label: string;
	href: string;
}

export interface SupportCardCopy {
	title: string;
	lead: string;
	steps: string[];
	footer: string;
	links: SupportLink[];
}

function cleanNumber(emergencyNumber: string | null): string | null {
	const trimmed = emergencyNumber?.trim();
	return trimmed ? trimmed : null;
}

const FOOTER: Record<SupportLanguage, string> = {
	en: "I'm here to listen, and I'm not a replacement for professional support.",
	id: 'Aku di sini untuk mendengarkan, tapi aku bukan pengganti bantuan profesional.'
};

const HELPLINE_URL = 'https://findahelpline.com';
const SETTINGS_SAFETY_HREF = '/settings#safety';

const LINK_LABELS: Record<SupportLanguage, { directory: string; settings: string }> = {
	en: {
		directory: 'Find a helpline in your country (findahelpline.com)',
		settings: 'Set your local emergency number in Settings'
	},
	id: {
		directory: 'Cari layanan bantuan di negaramu (findahelpline.com)',
		settings: 'Atur nomor darurat setempat di Pengaturan'
	}
};

function supportLinks(language: SupportLanguage, hasNumber: boolean): SupportLink[] {
	const labels = LINK_LABELS[language];
	const directory = { label: labels.directory, href: HELPLINE_URL };
	return hasNumber
		? [directory]
		: [directory, { label: labels.settings, href: SETTINGS_SAFETY_HREF }];
}

export function supportCardCopy(
	category: SupportCategory,
	language: SupportLanguage,
	emergencyNumber: string | null
): SupportCardCopy {
	const number = cleanNumber(emergencyNumber);
	const links = supportLinks(language, number !== null);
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
				footer: FOOTER.id,
				links
			};
		}
		return {
			title: 'Yuk, jaga agar semua orang tetap aman',
			lead: 'Sepertinya ada sesuatu yang terasa di luar kendali sekarang.',
			steps: [
				'Kalau bisa, menjauhlah sejenak dari situasinya, lalu hubungi seseorang yang kamu percaya.',
				`Kalau ada yang mungkin sedang dalam bahaya saat ini, segera hubungi layanan darurat setempat${suffix}.`
			],
			footer: FOOTER.id,
			links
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
			footer: FOOTER.en,
			links
		};
	}
	return {
		title: "Let's keep everyone safe",
		lead: 'It sounds like something feels out of control right now.',
		steps: [
			'Step away from the situation if you can, and reach someone you trust.',
			`If anyone might be in immediate danger, contact local emergency services${suffix}.`
		],
		footer: FOOTER.en,
		links
	};
}

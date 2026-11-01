import {
	DEFAULT_AI_MODEL,
	DEFAULT_AI_PROVIDER,
	PROVIDER_NAMES,
	type ProviderName
} from '$lib/config/provider-defaults';

export const SETTINGS_STORAGE_KEY = 'moonday_settings';
export const EMERGENCY_NUMBER_MAX_LENGTH = 24;

export type ThemePreference = 'dark' | 'light' | 'system';

export interface PersistedSettings {
	provider: ProviderName;
	model: string;
	responseLanguage: 'auto' | 'en' | 'id';
	voiceInputEnabled: boolean;
	voiceOutputEnabled: boolean;
	voiceRate: number;
	voiceName: string;
	memoryExtractionEnabled: boolean;
	proactiveCheckInsEnabled: boolean;
	proactiveCheckInFrequency: 'daily' | 'weekdays';
	proactiveCheckInTime: 'morning' | 'afternoon' | 'evening';
	localEmergencyNumber: string;
	theme: ThemePreference;
	checkInRemindersEnabled: boolean;
	onboardingCompleted: boolean;
}

export const DEFAULT_SETTINGS: PersistedSettings = {
	provider: DEFAULT_AI_PROVIDER,
	model: DEFAULT_AI_MODEL,
	responseLanguage: 'auto',
	voiceInputEnabled: true,
	voiceOutputEnabled: true,
	voiceRate: 1.15,
	voiceName: '',
	memoryExtractionEnabled: true,
	proactiveCheckInsEnabled: true,
	proactiveCheckInFrequency: 'daily',
	proactiveCheckInTime: 'morning',
	localEmergencyNumber: '',
	theme: 'dark',
	checkInRemindersEnabled: false,
	onboardingCompleted: false
};

/**
 * Trims, strips every character other than digits, `+`, space and `-`, caps the
 * length, and returns '' when no digit remains (so "abc" or "+" never persist).
 */
export function sanitizeEmergencyNumber(value: unknown): string {
	if (typeof value !== 'string') return '';
	const cleaned = value
		.replace(/[^0-9+\- ]/g, '')
		.trim()
		.slice(0, EMERGENCY_NUMBER_MAX_LENGTH)
		.trim();
	return /\d/.test(cleaned) ? cleaned : '';
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
	return typeof value === 'string' && (allowed as readonly string[]).includes(value)
		? (value as T)
		: fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
	return typeof value === 'boolean' ? value : fallback;
}

/** Pure: never throws. Unknown, missing or invalid fields fall back to defaults. */
export function parseSettings(raw: string | null): PersistedSettings {
	const defaults = DEFAULT_SETTINGS;
	if (!raw) return { ...defaults };
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return { ...defaults };
	}
	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
		return { ...defaults };
	}
	const p = parsed as Record<string, unknown>;
	return {
		provider: pick(p.provider, PROVIDER_NAMES, defaults.provider),
		model: typeof p.model === 'string' && p.model ? p.model : defaults.model,
		responseLanguage: pick(p.responseLanguage, ['auto', 'en', 'id'], defaults.responseLanguage),
		voiceInputEnabled: bool(p.voiceInputEnabled, defaults.voiceInputEnabled),
		voiceOutputEnabled: bool(p.voiceOutputEnabled, defaults.voiceOutputEnabled),
		voiceRate:
			typeof p.voiceRate === 'number' && p.voiceRate >= 0.7 && p.voiceRate <= 1.3
				? p.voiceRate
				: defaults.voiceRate,
		voiceName: typeof p.voiceName === 'string' ? p.voiceName : defaults.voiceName,
		memoryExtractionEnabled: bool(p.memoryExtractionEnabled, defaults.memoryExtractionEnabled),
		proactiveCheckInsEnabled: bool(p.proactiveCheckInsEnabled, defaults.proactiveCheckInsEnabled),
		proactiveCheckInFrequency: pick(
			p.proactiveCheckInFrequency,
			['daily', 'weekdays'],
			defaults.proactiveCheckInFrequency
		),
		proactiveCheckInTime: pick(
			p.proactiveCheckInTime,
			['morning', 'afternoon', 'evening'],
			defaults.proactiveCheckInTime
		),
		localEmergencyNumber: sanitizeEmergencyNumber(p.localEmergencyNumber),
		theme: pick(p.theme, ['dark', 'light', 'system'], defaults.theme),
		checkInRemindersEnabled: bool(p.checkInRemindersEnabled, defaults.checkInRemindersEnabled),
		onboardingCompleted: bool(p.onboardingCompleted, defaults.onboardingCompleted)
	};
}

export function serializeSettings(store: PersistedSettings): PersistedSettings {
	return {
		provider: store.provider,
		model: store.model,
		responseLanguage: store.responseLanguage,
		voiceInputEnabled: store.voiceInputEnabled,
		voiceOutputEnabled: store.voiceOutputEnabled,
		voiceRate: store.voiceRate,
		voiceName: store.voiceName,
		memoryExtractionEnabled: store.memoryExtractionEnabled,
		proactiveCheckInsEnabled: store.proactiveCheckInsEnabled,
		proactiveCheckInFrequency: store.proactiveCheckInFrequency,
		proactiveCheckInTime: store.proactiveCheckInTime,
		localEmergencyNumber: store.localEmergencyNumber,
		theme: store.theme,
		checkInRemindersEnabled: store.checkInRemindersEnabled,
		onboardingCompleted: store.onboardingCompleted
	};
}

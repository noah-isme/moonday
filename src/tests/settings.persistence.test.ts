import { describe, expect, it } from 'vitest';
import {
	DEFAULT_SETTINGS,
	parseSettings,
	sanitizeEmergencyNumber,
	serializeSettings,
	type PersistedSettings
} from '$lib/settings/persistence';

describe('settings persistence', () => {
	it('returns defaults for null, malformed or non-object input', () => {
		expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
		expect(parseSettings('{not json')).toEqual(DEFAULT_SETTINGS);
		expect(parseSettings('[1,2]')).toEqual(DEFAULT_SETTINGS);
		expect(parseSettings('null')).toEqual(DEFAULT_SETTINGS);
	});

	it('round-trips every field through serialize and parse', () => {
		const custom: PersistedSettings = {
			provider: 'claude',
			model: 'some-model',
			responseLanguage: 'id',
			voiceInputEnabled: false,
			voiceOutputEnabled: false,
			voiceRate: 0.9,
			voiceName: 'Voice A',
			memoryExtractionEnabled: false,
			proactiveCheckInsEnabled: false,
			proactiveCheckInFrequency: 'weekdays',
			proactiveCheckInTime: 'evening',
			localEmergencyNumber: '+62 119',
			theme: 'system',
			checkInRemindersEnabled: true,
			onboardingCompleted: true
		};
		const raw = JSON.stringify(serializeSettings({ ...custom }));
		expect(parseSettings(raw)).toEqual(custom);
	});

	it('falls back to dark for an invalid theme', () => {
		expect(parseSettings(JSON.stringify({ theme: 'purple' })).theme).toBe('dark');
		expect(parseSettings(JSON.stringify({ theme: 3 })).theme).toBe('dark');
		expect(parseSettings(JSON.stringify({ theme: 'light' })).theme).toBe('light');
	});

	it('validates the emergency number', () => {
		expect(sanitizeEmergencyNumber('  +1 800-123  ')).toBe('+1 800-123');
		expect(sanitizeEmergencyNumber('911abc')).toBe('911');
		expect(sanitizeEmergencyNumber('<script>')).toBe('');
		expect(sanitizeEmergencyNumber('+ -')).toBe('');
		expect(sanitizeEmergencyNumber(42)).toBe('');
		expect(sanitizeEmergencyNumber('1'.repeat(40))).toHaveLength(24);
		expect(
			parseSettings(JSON.stringify({ localEmergencyNumber: 'call me' })).localEmergencyNumber
		).toBe('');
	});

	it('gives legacy JSON without the new keys defaults and keeps old keys', () => {
		const legacy = JSON.stringify({
			provider: 'groq',
			model: 'm',
			responseLanguage: 'en',
			voiceRate: 1.0,
			proactiveCheckInTime: 'evening'
		});
		const parsed = parseSettings(legacy);
		expect(parsed.localEmergencyNumber).toBe('');
		expect(parsed.theme).toBe('dark');
		expect(parsed.checkInRemindersEnabled).toBe(false);
		expect(parsed.onboardingCompleted).toBe(false);
		expect(parsed.provider).toBe('groq');
		expect(parsed.model).toBe('m');
		expect(parsed.responseLanguage).toBe('en');
		expect(parsed.voiceRate).toBe(1.0);
		expect(parsed.proactiveCheckInTime).toBe('evening');
	});

	it('rejects invalid values per field', () => {
		const parsed = parseSettings(
			JSON.stringify({
				provider: 'nope',
				model: '',
				responseLanguage: 'fr',
				voiceRate: 5,
				voiceInputEnabled: 'yes',
				proactiveCheckInFrequency: 'monthly',
				proactiveCheckInTime: 'night',
				onboardingCompleted: 'yes'
			})
		);
		expect(parsed).toEqual(DEFAULT_SETTINGS);
	});

	it('defaults onboardingCompleted to false and round-trips it', () => {
		expect(DEFAULT_SETTINGS.onboardingCompleted).toBe(false);
		expect(parseSettings(null).onboardingCompleted).toBe(false);
		expect(parseSettings(JSON.stringify({ onboardingCompleted: true })).onboardingCompleted).toBe(
			true
		);
		expect(parseSettings(JSON.stringify({ onboardingCompleted: 1 })).onboardingCompleted).toBe(
			false
		);
		const done = serializeSettings({ ...DEFAULT_SETTINGS, onboardingCompleted: true });
		expect(done.onboardingCompleted).toBe(true);
		expect(parseSettings(JSON.stringify(done)).onboardingCompleted).toBe(true);
	});
});

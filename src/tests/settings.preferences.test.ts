import { describe, expect, it } from 'vitest';
import {
	SYNCED_PREFERENCE_KEYS,
	mergePreferences,
	sanitizePreferences,
	userPreferencesSchema,
	type SyncedPreferences
} from '$lib/settings/preferences';

const defaults: SyncedPreferences = {
	proactiveCheckInsEnabled: true,
	proactiveCheckInFrequency: 'daily',
	proactiveCheckInTime: 'morning',
	localEmergencyNumber: '',
	onboardingCompleted: false
};

describe('userPreferencesSchema', () => {
	it('lists exactly the five synced keys', () => {
		expect([...SYNCED_PREFERENCE_KEYS]).toEqual([
			'proactiveCheckInsEnabled',
			'proactiveCheckInFrequency',
			'proactiveCheckInTime',
			'localEmergencyNumber',
			'onboardingCompleted'
		]);
	});

	it('accepts a partial object, sanitises the emergency number and allows an empty one', () => {
		expect(userPreferencesSchema.parse({ localEmergencyNumber: ' +62 (21) 112 ' })).toEqual({
			localEmergencyNumber: '+62 21 112'
		});
		expect(userPreferencesSchema.parse({ localEmergencyNumber: '' })).toEqual({
			localEmergencyNumber: ''
		});
		expect(userPreferencesSchema.parse({})).toEqual({});
	});

	it('rejects invalid values', () => {
		expect(userPreferencesSchema.safeParse({ proactiveCheckInFrequency: 'hourly' }).success).toBe(
			false
		);
		expect(userPreferencesSchema.safeParse({ localEmergencyNumber: 'call mum' }).success).toBe(
			false
		);
		expect(userPreferencesSchema.safeParse({ onboardingCompleted: 'yes' }).success).toBe(false);
	});

	it('sanitizePreferences drops unknown keys and non-objects', () => {
		expect(sanitizePreferences({ theme: 'light', onboardingCompleted: true })).toEqual({
			onboardingCompleted: true
		});
		expect(sanitizePreferences(null)).toEqual({});
		expect(sanitizePreferences(['x'])).toEqual({});
	});
});

describe('mergePreferences', () => {
	it('empty server + no dirty keys pushes nothing', () => {
		const result = mergePreferences({
			local: { ...defaults, proactiveCheckInTime: 'evening' },
			server: {},
			dirty: [],
			pending: {}
		});
		expect(result.toPush).toEqual({});
		expect(result.effective.proactiveCheckInTime).toBe('evening');
	});

	it('server value overrides local', () => {
		const result = mergePreferences({
			local: { ...defaults, proactiveCheckInTime: 'evening' },
			server: { proactiveCheckInTime: 'afternoon', onboardingCompleted: true },
			dirty: ['proactiveCheckInTime'],
			pending: {}
		});
		expect(result.effective).toEqual({
			...defaults,
			proactiveCheckInTime: 'afternoon',
			onboardingCompleted: true
		});
		expect(result.toPush).toEqual({});
	});

	it('server empty string emergency number is kept and not pushed', () => {
		const result = mergePreferences({
			local: { ...defaults, localEmergencyNumber: '112' },
			server: { localEmergencyNumber: '' },
			dirty: ['localEmergencyNumber'],
			pending: {}
		});
		expect(result.effective.localEmergencyNumber).toBe('');
		expect(result.toPush).toEqual({});
	});

	it('dirty local key absent on server is pushed', () => {
		const result = mergePreferences({
			local: {
				...defaults,
				proactiveCheckInFrequency: 'weekdays',
				proactiveCheckInTime: 'evening'
			},
			server: { proactiveCheckInTime: 'morning' },
			dirty: ['proactiveCheckInFrequency', 'proactiveCheckInTime'],
			pending: {}
		});
		expect(result.toPush).toEqual({ proactiveCheckInFrequency: 'weekdays' });
		expect(result.effective.proactiveCheckInFrequency).toBe('weekdays');
		expect(result.effective.proactiveCheckInTime).toBe('morning');
	});

	it('pending key wins over server and is pushed', () => {
		const result = mergePreferences({
			local: { ...defaults, proactiveCheckInTime: 'evening' },
			server: { proactiveCheckInTime: 'morning' },
			dirty: [],
			pending: { proactiveCheckInTime: 'evening' }
		});
		expect(result.effective.proactiveCheckInTime).toBe('evening');
		expect(result.toPush).toEqual({ proactiveCheckInTime: 'evening' });
	});

	it('invalid server values are dropped', () => {
		const result = mergePreferences({
			local: { ...defaults, proactiveCheckInFrequency: 'weekdays' },
			server: {
				proactiveCheckInFrequency: 'hourly',
				proactiveCheckInsEnabled: 'yes',
				localEmergencyNumber: 42,
				theme: 'light'
			},
			dirty: [],
			pending: {}
		});
		expect(result.effective).toEqual({ ...defaults, proactiveCheckInFrequency: 'weekdays' });
		expect(result.toPush).toEqual({});
	});

	it('device B with defaults does not overwrite device A emergency number', () => {
		// Device A: the user typed 112 on this device, the server has nothing yet.
		const deviceA = mergePreferences({
			local: { ...defaults, localEmergencyNumber: '112' },
			server: {},
			dirty: ['localEmergencyNumber'],
			pending: {}
		});
		expect(deviceA.toPush).toEqual({ localEmergencyNumber: '112' });
		const server = { ...deviceA.toPush };

		// Device B: fresh defaults, nothing touched.
		const deviceB = mergePreferences({ local: { ...defaults }, server, dirty: [], pending: {} });
		expect(deviceB.effective.localEmergencyNumber).toBe('112');
		expect(deviceB.toPush).toEqual({});
	});
});

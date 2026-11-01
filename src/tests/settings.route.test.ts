import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { databaseAvailable } from './helpers/database';
import { DELETE, GET, PATCH } from '../routes/api/settings/+server';
import { closeDatabase } from '../lib/server/db/client';
import {
	getOrCreateDefaultUserProfile,
	getPreferences,
	resetPreferences
} from '../lib/server/db/queries/profiles';

/**
 * `/api/settings` (P7.3). DB-gated and re-runnable: it uses the default local
 * user/profile (created when missing) and resets its preferences around every case.
 */

type SettingsEvent = RequestEvent<Record<string, never>, '/api/settings'>;

function settingsEvent(method: string, body?: unknown): SettingsEvent {
	const request = new Request('http://localhost/api/settings', {
		method,
		headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
		body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
	});
	return { request, url: new URL(request.url), params: {} } as unknown as SettingsEvent;
}

describe.skipIf(!databaseAvailable)('/api/settings', () => {
	let userId: string;

	beforeAll(async () => {
		const { user } = await getOrCreateDefaultUserProfile();
		userId = user.id;
	});

	beforeEach(async () => {
		await resetPreferences(userId);
	});

	afterEach(async () => {
		await resetPreferences(userId);
	});

	afterAll(async () => {
		await closeDatabase();
	});

	it('GET returns {} for a fresh profile', async () => {
		const response = await GET(settingsEvent('GET'));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ preferences: {} });
	});

	it('PATCH merges a partial object', async () => {
		const first = await PATCH(settingsEvent('PATCH', { proactiveCheckInTime: 'evening' }));
		expect(first.status).toBe(200);
		expect(await first.json()).toEqual({ preferences: { proactiveCheckInTime: 'evening' } });

		const second = await PATCH(
			settingsEvent('PATCH', { localEmergencyNumber: ' 112 ', onboardingCompleted: true })
		);
		expect(second.status).toBe(200);
		const expected = {
			proactiveCheckInTime: 'evening',
			localEmergencyNumber: '112',
			onboardingCompleted: true
		};
		expect(await second.json()).toEqual({ preferences: expected });
		expect(await getPreferences(userId)).toEqual(expected);

		// An empty emergency number is a deliberate clear and is stored as such.
		const cleared = await PATCH(settingsEvent('PATCH', { localEmergencyNumber: '' }));
		expect((await cleared.json()).preferences.localEmergencyNumber).toBe('');

		const read = await GET(settingsEvent('GET'));
		expect((await read.json()).preferences).toEqual({ ...expected, localEmergencyNumber: '' });
	});

	it('PATCH rejects an invalid frequency with 400', async () => {
		const response = await PATCH(settingsEvent('PATCH', { proactiveCheckInFrequency: 'hourly' }));
		expect(response.status).toBe(400);
		expect((await response.json()).error).toBe('Invalid preferences.');

		// Unknown keys, non-object bodies and malformed JSON are rejected too.
		expect((await PATCH(settingsEvent('PATCH', { theme: 'light' }))).status).toBe(400);
		expect((await PATCH(settingsEvent('PATCH', ['x']))).status).toBe(400);
		expect((await PATCH(settingsEvent('PATCH', '{not json'))).status).toBe(400);
		expect(await getPreferences(userId)).toEqual({});
	});

	it('DELETE resets preferences to {}', async () => {
		await PATCH(settingsEvent('PATCH', { proactiveCheckInsEnabled: false }));
		expect(await getPreferences(userId)).toEqual({ proactiveCheckInsEnabled: false });

		const response = await DELETE(settingsEvent('DELETE'));
		expect(response.status).toBe(204);
		expect(await getPreferences(userId)).toEqual({});
	});
});

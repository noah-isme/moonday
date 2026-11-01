import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getOrCreateDefaultUserProfile,
	getPreferences,
	resetPreferences,
	updatePreferences
} from '$lib/server/db/queries/profiles';
import { userPreferencesSchema } from '$lib/settings/preferences';
import { logError } from '$lib/server/logging';

/**
 * Synced check-in preferences (`user_profiles.preferences`) for the single local
 * user. The settings store treats localStorage as a cache of these values.
 *
 * GET    → `{ preferences }` (creates the default user/profile on first use)
 * PATCH  → validates a partial object, merges it, returns `{ preferences }`; 400 on invalid
 * DELETE → resets to `{}`, 204
 */

export const GET: RequestHandler = async () => {
	try {
		const { user } = await getOrCreateDefaultUserProfile();
		return json({ preferences: await getPreferences(user.id) });
	} catch (error) {
		logError('settings.preferences.get_failed', error, { route: '/api/settings' });
		return json({ error: 'Failed to load preferences.' }, { status: 500 });
	}
};

export const PATCH: RequestHandler = async ({ request }) => {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Request body must be JSON.' }, { status: 400 });
	}

	const parsed = userPreferencesSchema.strict().safeParse(body);
	if (!parsed.success) {
		return json(
			{
				error: 'Invalid preferences.',
				issues: parsed.error.issues.map((issue) => ({
					path: issue.path.join('.'),
					message: issue.message
				}))
			},
			{ status: 400 }
		);
	}

	try {
		const { user } = await getOrCreateDefaultUserProfile();
		const preferences = await updatePreferences(user.id, parsed.data);
		if (!preferences) return json({ error: 'Profile not found.' }, { status: 404 });
		return json({ preferences });
	} catch (error) {
		logError('settings.preferences.patch_failed', error, { route: '/api/settings' });
		return json({ error: 'Failed to save preferences.' }, { status: 500 });
	}
};

export const DELETE: RequestHandler = async () => {
	try {
		const { user } = await getOrCreateDefaultUserProfile();
		await resetPreferences(user.id);
		return new Response(null, { status: 204 });
	} catch (error) {
		logError('settings.preferences.delete_failed', error, { route: '/api/settings' });
		return json({ error: 'Failed to reset preferences.' }, { status: 500 });
	}
};

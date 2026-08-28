import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getHealthMetadata } from '../metadata';
import { checkDatabaseReadiness } from '$lib/server/health/readiness';

export const GET: RequestHandler = async () => {
	const { release } = getHealthMetadata();
	const ready = await checkDatabaseReadiness();

	if (!ready) {
		return json(
			{ status: 'unavailable', release },
			{ status: 503, headers: { 'cache-control': 'no-store' } }
		);
	}

	return json({ status: 'ready', release }, { headers: { 'cache-control': 'no-store' } });
};

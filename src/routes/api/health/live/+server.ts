import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getHealthMetadata } from '../metadata';

/** Liveness is deliberately independent of the database and AI providers. */
export const GET: RequestHandler = () => {
	const { environment, release } = getHealthMetadata();
	return json({ status: 'ok', environment, release }, { headers: { 'cache-control': 'no-store' } });
};

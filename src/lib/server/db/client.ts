import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';
import { getRuntimeEnvironment } from '../config/runtime';

const connectionString = getRuntimeEnvironment().DATABASE_URL;

if (!connectionString) {
	throw new Error('DATABASE_URL environment variable is not set');
}

// The terminal client keeps stdout clean for conversational output; migration
// notices stay visible for the web app and scripts.
const quiet = getRuntimeEnvironment().MOONDAY_CLI === '1';

export const client = postgres(connectionString, {
	...(quiet ? { onnotice: () => {} } : {})
});
export const db = drizzle(client, { schema });

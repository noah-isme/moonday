import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import * as schema from './schema';
import { getRuntimeEnvironment } from '../config/runtime';
import { safeErrorMessage } from '../security/redaction';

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

// Run migrations on startup (server-side only)
if (typeof window === 'undefined') {
	if (!quiet) console.log('Checking and running database migrations...');
	try {
		await migrate(db, { migrationsFolder: 'src/lib/server/db/migrations' });
		if (!quiet) console.log('Database migrations verified/completed successfully.');
	} catch (err) {
		console.error(`Failed to run database migrations: ${safeErrorMessage(err)}`);
	}
}

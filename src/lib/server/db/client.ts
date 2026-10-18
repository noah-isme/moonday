import { building } from '$app/environment';
import * as schema from './schema';
import { getRuntimeEnvironment } from '../config/runtime';
import {
	createPgliteDatabase,
	createPostgresDatabase,
	mockPgliteDatabase,
	type DatabaseHandle,
	type DatabaseKind,
	type MoondayDatabase
} from './connect';
import { isPgliteUrl } from './db-guard';

const env = getRuntimeEnvironment();
const connectionString = env.DATABASE_URL;

if (!connectionString) {
	throw new Error('DATABASE_URL environment variable is not set');
}

// The terminal client keeps stdout clean for conversational output; migration
// notices stay visible for the web app and scripts.
const quiet = env.MOONDAY_CLI === '1';

// Postgres opens synchronously and never applies migrations here. A `pglite:` URL opens an
// in-process database that brings its own schema up to date (opt out with
// MOONDAY_PGLITE_AUTO_MIGRATE=0); during `vite build` it is a mock that opens nothing.
const handle: DatabaseHandle = isPgliteUrl(connectionString)
	? building
		? await mockPgliteDatabase({ schema })
		: await createPgliteDatabase(connectionString, {
				schema,
				quiet,
				autoMigrate: env.MOONDAY_PGLITE_AUTO_MIGRATE !== '0'
			})
	: createPostgresDatabase(connectionString, { schema, quiet });

export const db: MoondayDatabase = handle.db;
export const databaseKind: DatabaseKind = handle.kind;
export const closeDatabase = (options?: { timeout?: number }): Promise<void> =>
	handle.close(options);

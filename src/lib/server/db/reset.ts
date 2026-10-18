import * as schema from './schema';
import { sql } from 'drizzle-orm';
import { seed } from './seed';
import { safeErrorMessage } from '../security/redaction';
import { createDatabase } from './connect';
import { assertSafeDatabase, DEV_OR_TEST_DB_NAME } from './db-guard';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
	throw new Error('DATABASE_URL is not set');
}

async function reset() {
	assertSafeDatabase(connectionString, {
		allow: DEV_OR_TEST_DB_NAME,
		env: process.env,
		exemptInCi: false,
		purpose: 'db:reset'
	});
	console.log('Resetting database...');
	// One handle for truncate and seed: closing any handle on a file-backed PGlite directory
	// closes the single instance this process shares for it, so close exactly once.
	const handle = await createDatabase(connectionString!, {
		schema,
		quiet: true,
		// Ignored for Postgres URLs; MOONDAY_PGLITE_AUTO_MIGRATE=0 opts out, as in client.ts.
		autoMigrate: process.env.MOONDAY_PGLITE_AUTO_MIGRATE !== '0'
	});

	try {
		await handle.db.execute(
			sql`TRUNCATE TABLE "users", "character_profiles", "conversations", "daily_reflections", "memories", "memory_embeddings", "messages", "mood_logs", "ai_provider_logs" CASCADE;`
		);
		console.log('Database cleared.');

		console.log('Starting seed...');
		await seed(handle.db);
	} finally {
		await handle.close();
	}
	console.log('Reset and seed complete.');
}

reset().catch((err) => {
	console.error(`Reset failed: ${safeErrorMessage(err)}`);
	process.exit(1);
});

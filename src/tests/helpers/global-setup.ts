import { env } from '$env/dynamic/private';
import { assertSafeDatabase, TEST_DB_NAME } from '../../lib/server/db/db-guard';
import { probeDatabase } from './probe-database';

/**
 * Runs once in the main process, before any test file. Vitest isolates the module
 * registry per file, so this is the only place a one-off notice can be emitted —
 * and console.* is intercepted at module scope, hence the direct stderr write.
 */
export default async function setup() {
	// Abort before any connection when DATABASE_URL points at a non-test database (CI exempt).
	assertSafeDatabase(env.DATABASE_URL || process.env.DATABASE_URL, {
		allow: TEST_DB_NAME,
		env: process.env,
		exemptInCi: true,
		purpose: 'the test suite'
	});

	if (await probeDatabase()) return;

	process.stderr.write(
		'\n  The database is not reachable at DATABASE_URL.' +
			'\n  Database-backed suites are being SKIPPED — start Postgres with `bun run db:up`,' +
			'\n  or use `DATABASE_URL=pglite:memory`.\n\n'
	);
}

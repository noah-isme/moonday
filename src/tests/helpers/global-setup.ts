import { probeDatabase } from './probe-database';

/**
 * Runs once in the main process, before any test file. Vitest isolates the module
 * registry per file, so this is the only place a one-off notice can be emitted —
 * and console.* is intercepted at module scope, hence the direct stderr write.
 */
export default async function setup() {
	if (await probeDatabase()) return;

	process.stderr.write(
		'\n  Postgres is not reachable at DATABASE_URL.' +
			'\n  Database-backed suites are being SKIPPED — start it with `bun run db:up`.\n\n'
	);
}

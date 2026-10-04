/**
 * Guards destructive or test-only database work against the wrong database.
 *
 * Pure and dependency-free (no `$env` import) so Bun scripts and Vitest setup
 * can both use it. Error messages name the database, never the URL, so no
 * credentials reach the output.
 */

/** Test suites: the database name must contain a `test` segment. */
export const TEST_DB_NAME = /(^|_)test($|_)/;
/** Seed and reset: a `test` or `dev` segment. */
export const DEV_OR_TEST_DB_NAME = /(^|_)(test|dev)($|_)/;

export interface DatabaseGuardOptions {
	allow: RegExp;
	env: { CI?: string; MOONDAY_ALLOW_NON_TEST_DB?: string };
	exemptInCi: boolean;
	purpose: string;
}

/** Returns the database name from a connection URL, or null when there is no database path. */
export function databaseNameFromUrl(url: string): string | null {
	let pathname: string;
	try {
		pathname = new URL(url).pathname;
	} catch {
		return null;
	}
	const name = decodeURIComponent(pathname.replace(/^\/+/, '').split('/')[0] ?? '');
	return name === '' ? null : name;
}

export function assertSafeDatabase(
	databaseUrl: string | undefined,
	options: DatabaseGuardOptions
): void {
	if (!databaseUrl) return;
	const { allow, env, exemptInCi, purpose } = options;

	if (env.MOONDAY_ALLOW_NON_TEST_DB === '1') return;
	// Only the values CI providers actually set; `CI=false` or `CI=0` must not disable the guard.
	if (exemptInCi && (env.CI === 'true' || env.CI === '1')) return;

	const name = databaseNameFromUrl(databaseUrl);
	if (name !== null && allow.test(name)) return;

	const shown = name === null ? '(none; the driver would fall back to the user name)' : `"${name}"`;
	throw new Error(
		`Refusing to run ${purpose} against database ${shown}: the name must match ${allow}. ` +
			`Point DATABASE_URL at a dedicated database, or set MOONDAY_ALLOW_NON_TEST_DB=1 to override.`
	);
}

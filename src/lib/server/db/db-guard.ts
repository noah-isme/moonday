/**
 * Guards destructive or test-only database work against the wrong database.
 *
 * Pure and dependency-free (no `$env` import) so Bun scripts and Vitest setup
 * can both use it. Error messages name the database, never the URL, so no
 * credentials reach the output.
 */

import { basename, resolve, sep } from 'node:path';

/** Test suites: the database name must contain a `test` segment. */
export const TEST_DB_NAME = /(^|_)test($|_)/;
/** Seed and reset: a `test` or `dev` segment. */
export const DEV_OR_TEST_DB_NAME = /(^|_)(test|dev)($|_)/;

export interface DatabaseGuardOptions {
	allow: RegExp;
	env: {
		CI?: string;
		MOONDAY_ALLOW_NON_TEST_DB?: string;
		NODE_ENV?: string;
		APP_ENV?: string;
	};
	exemptInCi: boolean;
	purpose: string;
}

const PGLITE_PREFIX = 'pglite:';

export function isPgliteUrl(url: string): boolean {
	return url.startsWith(PGLITE_PREFIX);
}

export type PgliteTarget = { memory: true } | { memory: false; dataDir: string };

/** Thrown for a `pglite:` data directory that is empty, the working directory or one of its ancestors. */
export class UnsafePgliteDirectoryError extends Error {
	constructor() {
		// Never echoes the URL or the resolved path.
		super(
			'The PGlite data directory must be a dedicated subdirectory such as ./.pglite/dev; ' +
				'an empty path, the working directory, one of its parent directories or the filesystem root is not allowed.'
		);
		this.name = 'UnsafePgliteDirectoryError';
	}
}

/** True when `dir` is the working directory, an ancestor of it, or the filesystem root. */
function isWorkingDirOrAncestor(dir: string): boolean {
	const cwd = resolve(process.cwd());
	if (dir === cwd) return true;
	const prefix = dir.endsWith(sep) ? dir : dir + sep;
	return cwd.startsWith(prefix);
}

/**
 * Parses a `pglite:` URL: `pglite:memory` (or `memory://`) is in-memory, anything
 * else is a data directory (trailing slashes stripped, relative paths resolved
 * against the working directory). Throws `UnsafePgliteDirectoryError` for an empty
 * path, `.`, the working directory, any ancestor of it, or `/`: PGlite would write
 * its cluster files (and the sibling lock) straight into that directory.
 */
export function pgliteTarget(url: string): PgliteTarget {
	let rest = url.slice(PGLITE_PREFIX.length);
	if (rest.startsWith('//')) rest = rest.slice(2);
	if (/^memory(?::\/*|\/*)$/.test(rest)) return { memory: true };
	const trimmed = rest.length > 1 ? rest.replace(/\/+$/, '') : rest;
	if (trimmed === '') throw new UnsafePgliteDirectoryError();
	const dataDir = resolve(process.cwd(), trimmed);
	if (isWorkingDirOrAncestor(dataDir)) throw new UnsafePgliteDirectoryError();
	return { memory: false, dataDir };
}

/**
 * Returns the database name from a connection URL, or null when there is no database path.
 * For `pglite:` URLs this is the data directory's basename, or `memory`.
 */
export function databaseNameFromUrl(url: string): string | null {
	if (isPgliteUrl(url)) {
		let target: PgliteTarget;
		try {
			target = pgliteTarget(url);
		} catch (error) {
			if (error instanceof UnsafePgliteDirectoryError) return null;
			throw error;
		}
		if (target.memory) return 'memory';
		const name = basename(target.dataDir);
		return name === '' ? null : name;
	}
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

	const pglite = isPgliteUrl(databaseUrl);
	// Checked before the override: MOONDAY_ALLOW_NON_TEST_DB must not enable PGlite there.
	if (pglite && (env.NODE_ENV === 'production' || env.APP_ENV === 'staging')) {
		throw new Error(
			`Refusing to run ${purpose}: PGlite URLs are not allowed in production or staging environments.`
		);
	}

	// Also ahead of the override: an empty path, the working directory or an ancestor of it is
	// never a usable PGlite data directory.
	let pgliteMemory = false;
	if (pglite) {
		try {
			pgliteMemory = pgliteTarget(databaseUrl).memory;
		} catch (error) {
			if (!(error instanceof UnsafePgliteDirectoryError)) throw error;
			throw new Error(`Refusing to run ${purpose}: ${error.message}`, { cause: error });
		}
	}

	if (env.MOONDAY_ALLOW_NON_TEST_DB === '1') return;
	// Only the values CI providers actually set; `CI=false` or `CI=0` must not disable the guard.
	if (exemptInCi && (env.CI === 'true' || env.CI === '1')) return;

	// Nothing persistent to destroy.
	if (pgliteMemory) return;

	const name = databaseNameFromUrl(databaseUrl);
	if (name !== null && allow.test(name)) return;

	const shown = name === null ? '(none; the driver would fall back to the user name)' : `"${name}"`;
	throw new Error(
		`Refusing to run ${purpose} against database ${shown}: the name must match ${allow}. ` +
			`Point DATABASE_URL at a dedicated database, or set MOONDAY_ALLOW_NON_TEST_DB=1 to override.`
	);
}

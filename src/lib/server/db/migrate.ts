import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { safeErrorMessage } from '../security/redaction';
// No schema is passed or imported: this runner must stay free of `$env` so CI and staging
// can run it under plain bun with no env shim.
import { createDatabase } from './connect';

export const DEFAULT_MIGRATIONS_FOLDER = fileURLToPath(new URL('./migrations', import.meta.url));

export type MigrationEnvironment = Readonly<Record<string, string | undefined>>;

export type MigrationRunnerOptions = {
	/** Explicit override used by tests and embedding runtimes. */
	connectionString?: string;
	migrationsFolder?: string;
};

export class MigrationConfigurationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'MigrationConfigurationError';
	}
}

function nonEmpty(value: string | undefined): string | undefined {
	const trimmed = value?.trim();
	return trimmed || undefined;
}

/**
 * Resolve the migration-only connection first, with the normal application
 * connection as a local-development fallback. The URL is never included in
 * configuration errors or command output.
 */
export function resolveMigrationDatabaseUrl(
	environment: MigrationEnvironment = process.env
): string {
	const migrationUrl = nonEmpty(environment.MIGRATION_DATABASE_URL);
	const applicationUrl = nonEmpty(environment.DATABASE_URL);

	if (migrationUrl) return migrationUrl;
	if (applicationUrl) return applicationUrl;

	throw new MigrationConfigurationError(
		'MIGRATION_DATABASE_URL or DATABASE_URL must be set before running database migrations.'
	);
}

/**
 * Apply checked-in migrations using a short-lived, dedicated connection.
 * Shared application imports deliberately do not call this function.
 */
export async function runMigrations(options: MigrationRunnerOptions = {}): Promise<void> {
	const connectionString =
		nonEmpty(options.connectionString) ?? resolveMigrationDatabaseUrl(process.env);
	// postgres: a short-lived `max: 1` connection with notices silenced.
	// pglite: an in-process instance (sibling lock) migrated with the PGlite runner.
	const handle = await createDatabase(connectionString, { quiet: true, max: 1 });

	try {
		await handle.migrate(options.migrationsFolder ?? DEFAULT_MIGRATIONS_FOLDER);
	} finally {
		await handle.close({ timeout: 5 });
	}
}

/** Run the command and return a process-compatible exit code. */
export async function runMigrationCommand(
	environment: MigrationEnvironment = process.env
): Promise<number> {
	try {
		await runMigrations({ connectionString: resolveMigrationDatabaseUrl(environment) });
		console.log('Database migrations completed successfully.');
		return 0;
	} catch (error) {
		console.error(`Database migration failed: ${safeErrorMessage(error)}`);
		return 1;
	}
}

function isEntrypoint(): boolean {
	const entrypoint = process.argv[1];
	return Boolean(entrypoint && resolve(entrypoint) === fileURLToPath(import.meta.url));
}

if (isEntrypoint()) {
	process.exitCode = await runMigrationCommand();
}

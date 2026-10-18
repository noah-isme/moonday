import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const mocks = vi.hoisted(() => ({
	end: vi.fn(),
	postgres: vi.fn(),
	drizzle: vi.fn(),
	migrate: vi.fn()
}));

vi.mock('drizzle-orm/postgres-js', () => ({
	drizzle: mocks.drizzle
}));

vi.mock('postgres', () => ({
	default: mocks.postgres
}));

vi.mock('drizzle-orm/postgres-js/migrator', () => ({
	migrate: mocks.migrate
}));

import {
	DEFAULT_MIGRATIONS_FOLDER,
	MigrationConfigurationError,
	resolveMigrationDatabaseUrl,
	runMigrationCommand,
	runMigrations
} from '../lib/server/db/migrate';

describe('explicit database migration runner', () => {
	beforeEach(() => {
		mocks.end.mockResolvedValue(undefined);
		mocks.postgres.mockReturnValue({ end: mocks.end });
		mocks.drizzle.mockReturnValue({});
		mocks.migrate.mockResolvedValue(undefined);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		mocks.end.mockReset();
		mocks.postgres.mockReset();
		mocks.drizzle.mockReset();
		mocks.migrate.mockReset();
	});

	it('prefers the migration role URL and falls back to the app URL locally', () => {
		expect(
			resolveMigrationDatabaseUrl({
				MIGRATION_DATABASE_URL: ' postgres://migration:secret@example.test/moonday ',
				DATABASE_URL: 'postgres://app:secret@example.test/moonday'
			})
		).toBe('postgres://migration:secret@example.test/moonday');

		expect(
			resolveMigrationDatabaseUrl({ DATABASE_URL: 'postgres://app@example.test/moonday' })
		).toBe('postgres://app@example.test/moonday');
	});

	it('rejects a missing migration and application URL without exposing credentials', () => {
		expect(() => resolveMigrationDatabaseUrl({})).toThrow(MigrationConfigurationError);
		expect(() => resolveMigrationDatabaseUrl({ MIGRATION_DATABASE_URL: '   ' })).toThrow(
			'MIGRATION_DATABASE_URL or DATABASE_URL must be set'
		);
	});

	it('runs the checked-in migrations and always closes the connection', async () => {
		await runMigrations({
			connectionString: 'postgres://migration:secret@example.test/moonday',
			migrationsFolder: 'test/migrations'
		});

		expect(mocks.postgres).toHaveBeenCalledWith(
			'postgres://migration:secret@example.test/moonday',
			expect.objectContaining({ max: 1, onnotice: expect.any(Function) })
		);
		expect(mocks.migrate).toHaveBeenCalledWith(expect.anything(), {
			migrationsFolder: 'test/migrations'
		});
		expect(mocks.end).toHaveBeenCalledWith({ timeout: 5 });
	});

	it('closes the connection when migration execution fails', async () => {
		mocks.migrate.mockRejectedValueOnce(new Error('migration failed'));

		await expect(
			runMigrations({ connectionString: 'postgres://migration@example.test/moonday' })
		).rejects.toThrow('migration failed');
		expect(mocks.end).toHaveBeenCalledWith({ timeout: 5 });
	});

	it('returns a nonzero command result and redacts database credentials', async () => {
		mocks.migrate.mockRejectedValueOnce(
			new Error('connect failed at postgres://migration:top-secret@example.test/moonday')
		);
		const errorOutput = vi.spyOn(console, 'error').mockImplementation(() => {});

		await expect(
			runMigrationCommand({
				MIGRATION_DATABASE_URL: 'postgres://migration:top-secret@example.test/moonday'
			})
		).resolves.toBe(1);

		expect(errorOutput).toHaveBeenCalledWith(expect.stringContaining('Database migration failed:'));
		expect(errorOutput.mock.calls[0]?.[0]).not.toContain('top-secret');
	});

	it('returns a nonzero command result when migration configuration is missing', async () => {
		const errorOutput = vi.spyOn(console, 'error').mockImplementation(() => {});

		expect(await runMigrationCommand({})).toBe(1);
		expect(errorOutput).toHaveBeenCalledWith(
			'Database migration failed: MIGRATION_DATABASE_URL or DATABASE_URL must be set before running database migrations.'
		);
		expect(mocks.postgres).not.toHaveBeenCalled();
	});

	it('keeps migration execution out of the shared database client', () => {
		const source = readFileSync(new URL('../lib/server/db/client.ts', import.meta.url), 'utf8');

		expect(source).not.toContain('drizzle-orm/postgres-js/migrator');
		expect(source).not.toMatch(/\bmigrate\s*\(/);
	});

	it('uses the stable checked-in migration directory by default', async () => {
		await runMigrations({ connectionString: 'postgres://migration@example.test/moonday' });

		expect(mocks.migrate).toHaveBeenCalledWith(expect.anything(), {
			migrationsFolder: DEFAULT_MIGRATIONS_FOLDER
		});
	});
	describe('postgres path is pinned (staging runner)', () => {
		it('connects once to MIGRATION_DATABASE_URL in preference to DATABASE_URL', async () => {
			vi.spyOn(console, 'log').mockImplementation(() => {});

			await expect(
				runMigrationCommand({
					MIGRATION_DATABASE_URL: 'postgres://migration@example.test/moonday',
					DATABASE_URL: 'postgres://app@example.test/moonday'
				})
			).resolves.toBe(0);

			expect(mocks.postgres).toHaveBeenCalledTimes(1);
			expect(mocks.postgres).toHaveBeenCalledWith('postgres://migration@example.test/moonday', {
				max: 1,
				onnotice: expect.any(Function)
			});
		});

		it('falls back to DATABASE_URL when no migration URL is set', async () => {
			vi.spyOn(console, 'log').mockImplementation(() => {});

			await expect(
				runMigrationCommand({
					MIGRATION_DATABASE_URL: '  ',
					DATABASE_URL: 'postgres://app@example.test/moonday'
				})
			).resolves.toBe(0);

			expect(mocks.postgres).toHaveBeenCalledTimes(1);
			expect(mocks.postgres).toHaveBeenCalledWith('postgres://app@example.test/moonday', {
				max: 1,
				onnotice: expect.any(Function)
			});
		});

		it('throws the configuration error with the existing message when neither URL is set', async () => {
			const previousMigration = process.env.MIGRATION_DATABASE_URL;
			const previousApplication = process.env.DATABASE_URL;
			delete process.env.MIGRATION_DATABASE_URL;
			delete process.env.DATABASE_URL;
			try {
				await expect(runMigrations()).rejects.toThrow(MigrationConfigurationError);
				await expect(runMigrations()).rejects.toThrow(
					'MIGRATION_DATABASE_URL or DATABASE_URL must be set before running database migrations.'
				);
			} finally {
				if (previousMigration !== undefined) process.env.MIGRATION_DATABASE_URL = previousMigration;
				if (previousApplication !== undefined) process.env.DATABASE_URL = previousApplication;
			}
			expect(mocks.postgres).not.toHaveBeenCalled();
		});

		it('builds the drizzle client without a schema and migrates the default folder', async () => {
			await runMigrations({ connectionString: 'postgres://migration@example.test/moonday' });

			expect(mocks.drizzle).toHaveBeenCalledTimes(1);
			expect(mocks.drizzle.mock.calls[0]).toHaveLength(1);
			expect(mocks.migrate).toHaveBeenCalledTimes(1);
			expect(mocks.migrate).toHaveBeenCalledWith(expect.anything(), {
				migrationsFolder: DEFAULT_MIGRATIONS_FOLDER
			});
			expect(mocks.end).toHaveBeenCalledTimes(1);
			expect(mocks.end).toHaveBeenCalledWith({ timeout: 5 });
		});

		it('closes the connection exactly once when the migrator throws', async () => {
			mocks.migrate.mockRejectedValueOnce(new Error('migration failed'));

			await expect(
				runMigrations({ connectionString: 'postgres://migration@example.test/moonday' })
			).rejects.toThrow('migration failed');
			expect(mocks.end).toHaveBeenCalledTimes(1);
			expect(mocks.end).toHaveBeenCalledWith({ timeout: 5 });
		});

		it('returns 0 and logs the success line', async () => {
			const output = vi.spyOn(console, 'log').mockImplementation(() => {});

			await expect(
				runMigrationCommand({ DATABASE_URL: 'postgres://app@example.test/moonday' })
			).resolves.toBe(0);
			expect(output).toHaveBeenCalledWith('Database migrations completed successfully.');
		});

		it('returns 1 and logs the failure line without the URL', async () => {
			mocks.migrate.mockRejectedValueOnce(
				new Error('relation failed at postgres://migration:top-secret@example.test/moonday')
			);
			const output = vi.spyOn(console, 'log').mockImplementation(() => {});
			const errorOutput = vi.spyOn(console, 'error').mockImplementation(() => {});

			await expect(
				runMigrationCommand({
					DATABASE_URL: 'postgres://migration:top-secret@example.test/moonday'
				})
			).resolves.toBe(1);

			expect(output).not.toHaveBeenCalled();
			expect(errorOutput).toHaveBeenCalledTimes(1);
			const message = String(errorOutput.mock.calls[0]?.[0]);
			expect(message).toBe(
				'Database migration failed: relation failed at postgres://[REDACTED]@example.test/moonday'
			);
			expect(message).not.toContain('top-secret');
		});

		it('keeps the runner free of the schema and $env so it runs under plain bun', () => {
			const source = readFileSync(new URL('../lib/server/db/migrate.ts', import.meta.url), 'utf8');

			expect(source).not.toMatch(/from '\.\/schema'/);
			expect(source).not.toMatch(/import\s+\*\s+as\s+schema/);
			expect(source).not.toMatch(/from '\$env\//);
			expect(source).not.toMatch(/import .*env-shim/);
		});
	});

	it(
		'migrates a pglite: URL in process and never calls postgres',
		{ timeout: 60_000 },
		async () => {
			await runMigrations({ connectionString: 'pglite:memory' });

			expect(mocks.postgres).not.toHaveBeenCalled();
			expect(mocks.drizzle).not.toHaveBeenCalled();
			expect(mocks.migrate).not.toHaveBeenCalled();
			expect(mocks.end).not.toHaveBeenCalled();
		}
	);
});

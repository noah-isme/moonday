import {
	closeSync,
	existsSync,
	mkdirSync,
	openSync,
	readFileSync,
	unlinkSync,
	writeSync
} from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import type * as PgliteModule from '@electric-sql/pglite';
import type * as PgvectorModule from '@electric-sql/pglite-pgvector';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type * as DrizzlePgliteModule from 'drizzle-orm/pglite';
import type * as DrizzleMigratorModule from 'drizzle-orm/migrator';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate as migratePostgres } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { isPgliteUrl, pgliteTarget } from './db-guard';
// Type-only: this module must stay free of `$env` so the migration runner works under plain bun.
import type * as schema from './schema';

export type MoondaySchema = typeof schema;
export type MoondayDatabase = PgDatabase<PgQueryResultHKT, MoondaySchema>;
export type DatabaseKind = 'postgres' | 'pglite';

export interface DatabaseHandle {
	db: MoondayDatabase;
	kind: DatabaseKind;
	close(options?: { timeout?: number }): Promise<void>;
	migrate(migrationsFolder: string): Promise<void>;
}

export interface CreateDatabaseOptions {
	schema?: MoondaySchema;
	quiet?: boolean;
	max?: number;
	autoMigrate?: boolean;
}

export function createPostgresDatabase(
	url: string,
	options: CreateDatabaseOptions = {}
): DatabaseHandle {
	const { schema: schemaOption, quiet, max } = options;
	const client = postgres(url, {
		...(max ? { max } : {}),
		...(quiet ? { onnotice: () => {} } : {})
	});
	const db = schemaOption ? drizzle(client, { schema: schemaOption }) : drizzle(client);

	return {
		db: db as unknown as MoondayDatabase,
		kind: 'postgres',
		close: (closeOptions) => client.end(closeOptions),
		migrate: (migrationsFolder) =>
			migratePostgres(db as Parameters<typeof migratePostgres>[0], { migrationsFolder })
	};
}

// PGlite is a devDependency reached only through these non-static specifiers, so neither
// Vite nor adapter-node resolves or bundles it, and Postgres paths never execute it.
// Keep them plain string literals here (no imports, templates or computed values) and never
// enable constant inlining in vite.config.ts, or the bundlers could resolve them statically.
const PGLITE = '@electric-sql/pglite';
const PGVECTOR = '@electric-sql/pglite-pgvector';
const DRIZZLE_PGLITE = 'drizzle-orm/pglite';
const DRIZZLE_MIGRATOR = 'drizzle-orm/migrator';

/** Resolved lazily from the working directory on the PGlite path only (no asset URL). */
const PGLITE_MIGRATIONS_FOLDER = 'src/lib/server/db/migrations';

type PGliteInstance = InstanceType<typeof PgliteModule.PGlite>;

interface PgliteModules {
	PGlite: typeof PgliteModule.PGlite;
	vector: typeof PgvectorModule.vector;
	drizzle: typeof DrizzlePgliteModule.drizzle;
	readMigrationFiles: typeof DrizzleMigratorModule.readMigrationFiles;
}

async function loadPgliteModules(): Promise<PgliteModules> {
	const [pgliteModule, pgvectorModule, drizzleModule, migratorModule] = await Promise.all([
		import(/* @vite-ignore */ PGLITE) as Promise<typeof PgliteModule>,
		import(/* @vite-ignore */ PGVECTOR) as Promise<typeof PgvectorModule>,
		import(/* @vite-ignore */ DRIZZLE_PGLITE) as Promise<typeof DrizzlePgliteModule>,
		import(/* @vite-ignore */ DRIZZLE_MIGRATOR) as Promise<typeof DrizzleMigratorModule>
	]);
	return {
		PGlite: pgliteModule.PGlite,
		vector: pgvectorModule.vector,
		drizzle: drizzleModule.drizzle,
		readMigrationFiles: migratorModule.readMigrationFiles
	};
}

/** One open PGlite instance; file-backed ones are shared per data directory in this process. */
interface PgliteInstanceRecord {
	pg: PGliteInstance;
	modules: PgliteModules;
	/** Sibling lock file for file-backed directories; null in memory. */
	lockPath: string | null;
	/** The `exit` listener that removes the lock if the process ends without `close()`. */
	releaseOnExit: (() => void) | null;
	/** Set once auto-migration has started, so it runs once per instance. */
	migration: Promise<void> | null;
	closing: Promise<void> | null;
}

const CACHE_KEY = Symbol.for('moonday.pglite');

/**
 * Open promises keyed by resolved data directory. Kept on `globalThis` so Vite SSR module
 * re-evaluation (HMR) reuses the instance instead of opening the directory a second time.
 */
function pgliteCache(): Map<string, Promise<PgliteInstanceRecord>> {
	const holder = globalThis as typeof globalThis & {
		[CACHE_KEY]?: Map<string, Promise<PgliteInstanceRecord>>;
	};
	holder[CACHE_KEY] ??= new Map();
	return holder[CACHE_KEY];
}

function lockPathFor(dataDir: string): string {
	return `${dataDir}.lock`;
}

type LockState = { held: false } | { held: true; pid: number | null };

/** Reads an existing lock file. Unparsable counts as held; EPERM from the probe counts as alive. */
function readLockState(lockPath: string): LockState {
	let raw: string;
	try {
		raw = readFileSync(lockPath, 'utf8');
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { held: false };
		throw error;
	}
	let pid: unknown;
	try {
		pid = (JSON.parse(raw) as { pid?: unknown }).pid;
	} catch {
		return { held: true, pid: null };
	}
	if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) {
		return { held: true, pid: null };
	}
	try {
		process.kill(pid, 0);
		return { held: true, pid };
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === 'ESRCH') return { held: false };
		// EPERM: the process exists but belongs to someone else.
		return { held: true, pid };
	}
}

function alreadyOpenError(dataDir: string, pid: number | null): Error {
	return new Error(
		`PGlite data directory ${basename(dataDir)} is already open by process ${pid ?? 'unknown'} ` +
			'(for example `bun run dev`). Stop it first, or point DATABASE_URL at another directory.'
	);
}

function tryCreateLock(lockPath: string): boolean {
	let fd: number;
	try {
		fd = openSync(lockPath, 'wx');
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
		throw error;
	}
	try {
		writeSync(
			fd,
			JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), cwd: process.cwd() })
		);
	} finally {
		closeSync(fd);
	}
	return true;
}

function takeoverPathFor(lockPath: string): string {
	return `${lockPath}.takeover`;
}

function takeoverTimeoutError(dataDir: string, pid: number | null): Error {
	return new Error(
		`PGlite data directory ${basename(dataDir)} is already open, or being taken over by process ` +
			`${pid ?? 'unknown'} (for example \`bun run dev\`). Stop it first, or point DATABASE_URL at ` +
			`another directory. If no other process is running, a takeover was interrupted: delete ` +
			`${basename(dataDir)}.lock.takeover next to the data directory and retry.`
	);
}

const sleep = (ms: number) => new Promise<void>((resolveSleep) => setTimeout(resolveSleep, ms));

export interface AcquirePgliteLockOptions {
	/** How long to wait for another process's stale-lock takeover to finish. */
	takeoverWaitMs?: number;
}

/**
 * Takes the sibling lock for a data directory, or throws if another live process holds it.
 *
 * A stale lock (dead pid) is replaced only while holding a second exclusive file,
 * `<dataDir>.lock.takeover`, so two processes that saw the same dead pid cannot both remove
 * and recreate the lock: the takeover holder re-reads the lock, removes it only if it is still
 * stale, and creates the new one with `wx`. Everything between taking and releasing the takeover
 * file is synchronous. A takeover file is never removed by anyone but its creator; one left by a
 * process killed mid-takeover makes this wait `takeoverWaitMs`, then fail with a clear error.
 * Exported for tests.
 */
export async function acquirePgliteLock(
	dataDir: string,
	options: AcquirePgliteLockOptions = {}
): Promise<string> {
	const lockPath = lockPathFor(dataDir);
	const takeoverPath = takeoverPathFor(lockPath);
	const deadline = Date.now() + (options.takeoverWaitMs ?? 2_000);

	for (;;) {
		if (tryCreateLock(lockPath)) return lockPath;

		const state = readLockState(lockPath);
		// A lock already held by this process without a cached instance is not ours to reuse.
		if (state.held) throw alreadyOpenError(dataDir, state.pid);

		if (tryCreateLock(takeoverPath)) {
			try {
				// Only takeover holders remove a lock they did not create, so what is read here stays
				// put until the unlink below.
				const current = readLockState(lockPath);
				if (current.held) throw alreadyOpenError(dataDir, current.pid);
				try {
					unlinkSync(lockPath);
				} catch (error) {
					if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
				}
				if (tryCreateLock(lockPath)) return lockPath;
				// A process that found no lock at all created one in between.
				const raced = readLockState(lockPath);
				throw alreadyOpenError(dataDir, raced.held ? raced.pid : null);
			} finally {
				removeLock(takeoverPath);
			}
		}

		// Another process is taking over (or died doing so): wait for it, then look again.
		if (Date.now() >= deadline) {
			const holder = readLockState(takeoverPath);
			throw takeoverTimeoutError(dataDir, holder.held ? holder.pid : null);
		}
		await sleep(20);
	}
}

function removeLock(lockPath: string): void {
	try {
		unlinkSync(lockPath);
	} catch {
		// Already gone.
	}
}

/**
 * Whether another process holds the lock for this PGlite data directory.
 * A lock held by this process counts as free (this process can use its own instance).
 */
export function isPgliteDirLocked(dataDir: string): boolean {
	const lockPath = lockPathFor(dataDir);
	if (!existsSync(lockPath)) return false;
	const state = readLockState(lockPath);
	return state.held && state.pid !== process.pid;
}

/**
 * Applies pending migrations with the same bookkeeping as drizzle's pg `dialect.migrate`
 * (`drizzle.__drizzle_migrations`, applied when `created_at` < the folder timestamp), but runs
 * each statement chunk with `exec`. PGlite's `query` uses the extended protocol, which rejects
 * a chunk holding several statements (e.g. `0003_add_traits.sql` has no breakpoints); `exec`
 * uses the simple protocol, as postgres-js does for parameterless queries.
 */
async function migratePgliteInstance(
	record: PgliteInstanceRecord,
	migrationsFolder: string
): Promise<void> {
	const { pg, modules } = record;
	const migrations = modules.readMigrationFiles({ migrationsFolder });
	await pg.exec('CREATE SCHEMA IF NOT EXISTS "drizzle"');
	await pg.exec(
		'CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)'
	);
	const { rows } = await pg.query<{ created_at: string | number | null }>(
		'select id, hash, created_at from "drizzle"."__drizzle_migrations" order by created_at desc limit 1'
	);
	const lastDbMigration = rows[0];
	await pg.transaction(async (tx) => {
		for (const migration of migrations) {
			if (!lastDbMigration || Number(lastDbMigration.created_at) < migration.folderMillis) {
				for (const statement of migration.sql) {
					await tx.exec(statement);
				}
				await tx.query(
					'insert into "drizzle"."__drizzle_migrations" ("hash", "created_at") values ($1, $2)',
					[migration.hash, migration.folderMillis]
				);
			}
		}
	});
}

async function openPgliteInstance(dataDir: string | null): Promise<PgliteInstanceRecord> {
	let lockPath: string | null = null;
	let releaseOnExit: (() => void) | null = null;
	if (dataDir !== null) {
		// Lock before PGlite touches the directory: a second process must fail, not open it.
		mkdirSync(dirname(dataDir), { recursive: true });
		lockPath = await acquirePgliteLock(dataDir);
		const heldLock = lockPath;
		releaseOnExit = () => removeLock(heldLock);
		process.once('exit', releaseOnExit);
	}

	let pg: PGliteInstance | null = null;
	try {
		const modules = await loadPgliteModules();
		pg = new modules.PGlite({
			dataDir: dataDir ?? 'memory://',
			extensions: { vector: modules.vector }
		});
		await pg.waitReady;
		await pg.exec('CREATE EXTENSION IF NOT EXISTS vector');
		return { pg, modules, lockPath, releaseOnExit, migration: null, closing: null };
	} catch (error) {
		if (pg && !pg.closed) await pg.close().catch(() => {});
		if (releaseOnExit) process.removeListener('exit', releaseOnExit);
		if (lockPath) removeLock(lockPath);
		throw error;
	}
}

function closePgliteInstance(
	record: PgliteInstanceRecord,
	dataDir: string | null,
	opened: Promise<PgliteInstanceRecord>
): Promise<void> {
	record.closing ??= (async () => {
		if (dataDir !== null) {
			const cache = pgliteCache();
			if (cache.get(dataDir) === opened) cache.delete(dataDir);
		}
		if (!record.pg.closed) await record.pg.close();
		// Only after the directory is closed may another process take it over.
		if (record.releaseOnExit) process.removeListener('exit', record.releaseOnExit);
		if (record.lockPath) removeLock(record.lockPath);
	})();
	return record.closing;
}

export async function createPgliteDatabase(
	url: string,
	options: CreateDatabaseOptions = {}
): Promise<DatabaseHandle> {
	const target = pgliteTarget(url);
	const dataDir = target.memory ? null : target.dataDir;

	let opened: Promise<PgliteInstanceRecord>;
	if (dataDir === null) {
		opened = openPgliteInstance(null);
	} else {
		const cache = pgliteCache();
		const cached = cache.get(dataDir);
		if (cached) {
			opened = cached;
		} else {
			opened = openPgliteInstance(dataDir);
			cache.set(dataDir, opened);
			// A failed open must not poison the cache.
			opened.catch(() => {
				if (cache.get(dataDir) === opened) cache.delete(dataDir);
			});
		}
	}

	const record = await opened;
	const { drizzle: drizzlePglite } = record.modules;
	// Built per call so an HMR reload of schema.ts is honoured; the instance is shared.
	const db = options.schema
		? drizzlePglite(record.pg, { schema: options.schema })
		: drizzlePglite(record.pg);
	const migrate = (migrationsFolder: string) => migratePgliteInstance(record, migrationsFolder);

	if (options.autoMigrate) {
		record.migration ??= (async () => {
			await migrate(resolve(process.cwd(), PGLITE_MIGRATIONS_FOLDER));
			if (!options.quiet) {
				console.log(
					`PGlite: migrations up to date (${dataDir === null ? 'memory' : basename(dataDir)})`
				);
			}
		})();
		try {
			await record.migration;
		} catch (error) {
			record.migration = null;
			throw error;
		}
	}

	return {
		db: db as unknown as MoondayDatabase,
		kind: 'pglite',
		close: () => closePgliteInstance(record, dataDir, opened),
		migrate
	};
}

/**
 * A query-less PGlite-flavoured handle for `vite build`: SvelteKit's analyse step evaluates
 * server modules, and this opens nothing, so the build never touches a PGlite directory.
 */
export async function mockPgliteDatabase(
	options: Pick<CreateDatabaseOptions, 'schema'> = {}
): Promise<DatabaseHandle> {
	const { drizzle: drizzlePglite } = (await import(
		/* @vite-ignore */ DRIZZLE_PGLITE
	)) as typeof DrizzlePgliteModule;
	const db = options.schema ? drizzlePglite.mock({ schema: options.schema }) : drizzlePglite.mock();
	return {
		db: db as unknown as MoondayDatabase,
		kind: 'pglite',
		close: async () => {},
		migrate: async () => {}
	};
}

export function createDatabase(
	url: string,
	options: CreateDatabaseOptions = {}
): DatabaseHandle | Promise<DatabaseHandle> {
	return isPgliteUrl(url)
		? createPgliteDatabase(url, options)
		: createPostgresDatabase(url, options);
}

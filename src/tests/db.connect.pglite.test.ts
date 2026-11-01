import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import {
	existsSync,
	mkdirSync,
	readdirSync,
	mkdtempSync,
	rmdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { sql } from 'drizzle-orm';
import * as schema from '../lib/server/db/schema';
import { acquirePgliteLock, createDatabase, isPgliteDirLocked } from '../lib/server/db/connect';
import { closeDatabase, databaseKind } from '../lib/server/db/client';
import { createUser } from '../lib/server/db/queries/users';
import { createMemoryWithEmbedding, searchMemories } from '../lib/server/db/queries/memories';
import { collectUserExport } from '../lib/server/db/queries/export';

// The query modules import the global `db` from `../client`; back it with an in-memory PGlite
// so this suite needs neither Postgres nor `.env`.
vi.mock('../lib/server/db/client', async () => {
	const { createDatabase: create } = await import('../lib/server/db/connect');
	const schemaModule = await import('../lib/server/db/schema');
	const handle = await create('pglite:memory', {
		schema: schemaModule,
		autoMigrate: true,
		quiet: true
	});
	return { db: handle.db, closeDatabase: handle.close, databaseKind: handle.kind };
});

const OPEN_TIMEOUT = 120_000;

/** The PGlite instance behind a drizzle database (drizzle exposes it as `$client`). */
function pgOf(handle: { db: unknown }): unknown {
	return (handle.db as { $client: unknown }).$client;
}

function journalEntryCount(): number {
	const journal = JSON.parse(
		readFileSync(new URL('../lib/server/db/migrations/meta/_journal.json', import.meta.url), 'utf8')
	) as { entries: unknown[] };
	return journal.entries.length;
}

async function migrationRowCount(handle: Awaited<ReturnType<typeof createDatabase>>) {
	const rows = await handle.db
		.select({ count: sql<number>`count(*)::int` })
		.from(sql`drizzle.__drizzle_migrations`);
	return rows[0]?.count;
}

describe('PGlite in-memory database behind the shared client', () => {
	afterAll(async () => {
		await closeDatabase();
	});

	it(
		'round-trips an encrypted memory, its vector embedding and the read-only export',
		async () => {
			expect(databaseKind).toBe('pglite');

			const user = await createUser({ displayName: 'PGlite Test User' });
			const embedding = Array.from({ length: schema.EMBEDDING_DIMENSION }, (_, i) =>
				i === 0 ? 1 : i % 7 === 0 ? 0.25 : 0
			);
			const memory = await createMemoryWithEmbedding(
				{
					userId: user.id,
					type: 'core_memory',
					title: 'Evening walks',
					content: 'Walking by the river in the evening helps me unwind.',
					importance: 6,
					confidence: 0.9
				},
				embedding
			);

			const results = await searchMemories(user.id, embedding);
			expect(results).toHaveLength(1);
			expect(results[0]?.id).toBe(memory.id);
			expect(Number(results[0]?.similarity)).toBeGreaterThan(0.99);
			expect(results[0]?.content).toBe('Walking by the river in the evening helps me unwind.');

			const exported = await collectUserExport(user.id);
			expect(exported.memories.map((m) => m.id)).toEqual([memory.id]);
			expect(exported.memories[0]?.content).toBe(
				'Walking by the river in the evening helps me unwind.'
			);
			expect(exported.undecryptableRows).toBe(0);
		},
		OPEN_TIMEOUT
	);
});

describe('PGlite migration runner', () => {
	it(
		'migrates a fresh database to every table and makes a second run a no-op',
		async () => {
			const migrationsFolder = join(process.cwd(), 'src/lib/server/db/migrations');
			const handle = await createDatabase('pglite:memory', { quiet: true });
			try {
				await handle.migrate(migrationsFolder);
				const tableCount = async () => {
					const rows = await handle.db
						.select({ count: sql<number>`count(*)::int` })
						.from(sql`information_schema.tables`)
						.where(sql`table_schema = 'public' and table_type = 'BASE TABLE'`);
					return rows[0]?.count;
				};
				const lastMigrationId = async () => {
					const rows = await handle.db
						.select({ id: sql<number>`max(id)::int` })
						.from(sql`drizzle.__drizzle_migrations`);
					return rows[0]?.id;
				};

				expect(await tableCount()).toBe(12);
				expect(journalEntryCount()).toBe(11);
				expect(await migrationRowCount(handle)).toBe(11);
				const lastId = await lastMigrationId();

				await handle.migrate(migrationsFolder);
				expect(await tableCount()).toBe(12);
				expect(await migrationRowCount(handle)).toBe(11);
				expect(await lastMigrationId()).toBe(lastId);
			} finally {
				await handle.close();
			}
		},
		OPEN_TIMEOUT
	);
});

describe('PGlite migration 0010_user_preferences', () => {
	it(
		'adds user_profiles.preferences as NOT NULL jsonb defaulting to {}, idempotently',
		async () => {
			const migrationsFolder = join(process.cwd(), 'src/lib/server/db/migrations');
			const handle = await createDatabase('pglite:memory', { quiet: true });
			try {
				await handle.migrate(migrationsFolder);
				const columns = await handle.db.execute(
					sql`select data_type, is_nullable, column_default from information_schema.columns where table_name = 'user_profiles' and column_name = 'preferences'`
				);
				const rows = (columns as unknown as { rows: Record<string, unknown>[] }).rows;
				expect(rows).toEqual([
					{ data_type: 'jsonb', is_nullable: 'NO', column_default: "'{}'::jsonb" }
				]);

				const [user] = await handle.db
					.execute(sql`insert into users (display_name) values ('Prefs') returning id`)
					.then((result) => (result as unknown as { rows: { id: string }[] }).rows);
				await handle.db.execute(
					sql`insert into user_profiles (id, name) values (${user.id}, 'Prefs')`
				);
				const profile = await handle.db.execute(
					sql`select preferences from user_profiles where id = ${user.id}`
				);
				expect((profile as unknown as { rows: unknown[] }).rows).toEqual([{ preferences: {} }]);

				// The statement itself is re-runnable (IF NOT EXISTS), independent of the journal.
				const statement = readFileSync(join(migrationsFolder, '0010_user_preferences.sql'), 'utf8')
					.split('\n')
					.filter((line) => !line.startsWith('--'))
					.join('\n');
				await handle.db.execute(sql.raw(statement));
				expect(
					(
						(await handle.db.execute(
							sql`select count(*)::int as n from information_schema.columns where table_name = 'user_profiles' and column_name = 'preferences'`
						)) as unknown as { rows: { n: number }[] }
					).rows[0]?.n
				).toBe(1);
			} finally {
				await handle.close();
			}
		},
		OPEN_TIMEOUT
	);
});

describe('file-backed PGlite: instance cache and sibling lock', () => {
	const scratchRoot = join(homedir(), '.cache', 'moonday-pglite-tests');
	let root: string;
	const children: ChildProcess[] = [];

	beforeAll(() => {
		mkdirSync(scratchRoot, { recursive: true });
		root = mkdtempSync(join(scratchRoot, 'run-'));
	});

	afterAll(() => {
		for (const child of children) child.kill('SIGKILL');
		rmSync(root, { recursive: true, force: true });
		try {
			rmdirSync(scratchRoot);
		} catch {
			// Not empty (another run) or already gone.
		}
	});

	it(
		'shares one instance per directory, migrates once, and releases the sibling lock on close',
		async () => {
			const dataDir = join(root, 'moonday_test');
			const url = `pglite:${dataDir}`;
			const lockPath = `${dataDir}.lock`;
			const log = vi.spyOn(console, 'log').mockImplementation(() => {});

			try {
				const [first, second] = await Promise.all([
					createDatabase(url, { schema, autoMigrate: true }),
					createDatabase(url, { schema, autoMigrate: true })
				]);
				const third = await createDatabase(url, { schema, autoMigrate: true });

				expect(first.kind).toBe('pglite');
				expect(pgOf(second)).toBe(pgOf(first));
				expect(pgOf(third)).toBe(pgOf(first));
				// A fresh drizzle per call over the shared instance.
				expect(second.db).not.toBe(first.db);

				expect(await migrationRowCount(first)).toBe(journalEntryCount());
				const migrationLogs = log.mock.calls.filter(([line]) =>
					String(line).startsWith('PGlite: migrations up to date')
				);
				expect(migrationLogs).toEqual([['PGlite: migrations up to date (moonday_test)']]);

				// Sibling of the directory, never inside it; taken before PGlite wrote its files.
				expect(existsSync(lockPath)).toBe(true);
				expect(existsSync(join(dataDir, 'moonday_test.lock'))).toBe(false);
				// ctime, not mtime: PGlite restores PG_VERSION with a preserved (second-resolution) mtime.
				expect(statSync(lockPath).ctimeMs).toBeLessThanOrEqual(
					statSync(join(dataDir, 'PG_VERSION')).ctimeMs
				);
				expect(JSON.parse(readFileSync(lockPath, 'utf8'))).toMatchObject({
					pid: process.pid,
					cwd: process.cwd()
				});
				expect(isPgliteDirLocked(dataDir)).toBe(false);

				await first.close();
				expect(existsSync(lockPath)).toBe(false);

				const reopened = await createDatabase(url, { schema, autoMigrate: true });
				expect(pgOf(reopened)).not.toBe(pgOf(first));
				expect(await migrationRowCount(reopened)).toBe(journalEntryCount());
				await reopened.close();
				expect(existsSync(lockPath)).toBe(false);
			} finally {
				log.mockRestore();
			}
		},
		OPEN_TIMEOUT
	);

	it(
		'takes over a lock left by a dead process',
		async () => {
			const dataDir = join(root, 'stale_test');
			const lockPath = `${dataDir}.lock`;
			const exited = spawn('true');
			const deadPid = exited.pid;
			await new Promise((resolveExit) => exited.once('exit', resolveExit));
			expect(deadPid).toBeTypeOf('number');
			writeFileSync(lockPath, JSON.stringify({ pid: deadPid, startedAt: 'x', cwd: '/' }));

			const handle = await createDatabase(`pglite:${dataDir}`, { quiet: true });
			expect(JSON.parse(readFileSync(lockPath, 'utf8')).pid).toBe(process.pid);
			await handle.close();
			expect(existsSync(lockPath)).toBe(false);
		},
		OPEN_TIMEOUT
	);

	it('treats an unparsable lock file as held and does not open the directory', async () => {
		const dataDir = join(root, 'garbled_test');
		const lockPath = `${dataDir}.lock`;
		writeFileSync(lockPath, 'not json');

		await expect(createDatabase(`pglite:${dataDir}`, { quiet: true })).rejects.toThrow(
			/PGlite data directory garbled_test is already open by process unknown/
		);
		expect(existsSync(dataDir)).toBe(false);
		expect(existsSync(lockPath)).toBe(true);
		expect(isPgliteDirLocked(dataDir)).toBe(true);
	});

	it(
		'refuses a directory locked by a live process, then opens once the lock is gone',
		async () => {
			const dataDir = join(root, 'held_test');
			const lockPath = `${dataDir}.lock`;
			const child = spawn('sleep', ['30']);
			children.push(child);
			expect(child.pid).toBeTypeOf('number');
			writeFileSync(lockPath, JSON.stringify({ pid: child.pid, startedAt: 'x', cwd: '/' }));

			await expect(createDatabase(`pglite:${dataDir}`, { quiet: true })).rejects.toThrow(
				`PGlite data directory held_test is already open by process ${child.pid} (for example \`bun run dev\`). Stop it first, or point DATABASE_URL at another directory.`
			);
			expect(isPgliteDirLocked(dataDir)).toBe(true);
			// The lock is checked before PGlite creates anything in the directory.
			expect(existsSync(join(dataDir, 'PG_VERSION'))).toBe(false);

			child.kill('SIGKILL');
			await new Promise((resolveExit) => child.once('exit', resolveExit));
			expect(isPgliteDirLocked(dataDir)).toBe(false);

			// The failed open left no cache entry behind.
			const handle = await createDatabase(`pglite:${dataDir}`, { quiet: true });
			expect(existsSync(join(dataDir, 'PG_VERSION'))).toBe(true);
			await handle.close();
			expect(existsSync(lockPath)).toBe(false);
		},
		OPEN_TIMEOUT
	);
});

describe('stale-lock takeover across processes', () => {
	const scratchRoot = join(homedir(), '.cache', 'moonday-pglite-tests');
	const connectPath = new URL('../lib/server/db/connect.ts', import.meta.url).pathname;
	let root: string;

	beforeAll(() => {
		mkdirSync(scratchRoot, { recursive: true });
		root = mkdtempSync(join(scratchRoot, 'takeover-'));
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
		try {
			rmdirSync(scratchRoot);
		} catch {
			// Not empty (another run) or already gone.
		}
	});

	async function deadPid(): Promise<number> {
		const exited = spawn('true');
		const pid = exited.pid;
		await new Promise((resolveExit) => exited.once('exit', resolveExit));
		if (typeof pid !== 'number') throw new Error('no pid');
		return pid;
	}

	/**
	 * Runs acquirePgliteLock in a separate bun process starting at `startAt` (epoch ms) and resolves
	 * with its one-line result. The child stays alive (holding whatever it acquired) until killed,
	 * so a winner's lock never turns stale while the others are still trying.
	 */
	function acquireInChild(
		dataDir: string,
		startAt: number,
		running: ChildProcess[]
	): Promise<string> {
		const script = `
			const { acquirePgliteLock } = await import(${JSON.stringify(connectPath)});
			while (Date.now() < ${startAt}) {}
			try {
				await acquirePgliteLock(${JSON.stringify(dataDir)}, { takeoverWaitMs: 3000 });
				console.log('ok');
			} catch (error) {
				console.log('busy ' + error.message);
			}
			setInterval(() => {}, 1000);
		`;
		return new Promise((resolveRun, rejectRun) => {
			// cwd outside the repo so bun does not load the project's .env.
			const child = spawn('bun', ['-e', script], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
			running.push(child);
			let out = '';
			let err = '';
			child.stdout?.on('data', (chunk) => {
				out += chunk;
				if (out.includes('\n')) resolveRun(out.split('\n')[0].trim());
			});
			child.stderr?.on('data', (chunk) => (err += chunk));
			child.once('error', rejectRun);
			child.once('exit', (code) => rejectRun(new Error(`child exited early (${code}): ${err}`)));
		});
	}

	it(
		'lets exactly one of several concurrent processes take over the same stale lock',
		async () => {
			for (let round = 0; round < 5; round += 1) {
				const dataDir = join(root, `race_${round}_test`);
				const lockPath = `${dataDir}.lock`;
				writeFileSync(lockPath, JSON.stringify({ pid: await deadPid(), startedAt: 'x', cwd: '/' }));

				const running: ChildProcess[] = [];
				try {
					const startAt = Date.now() + 3_000;
					const results = await Promise.all(
						Array.from({ length: 4 }, () => acquireInChild(dataDir, startAt, running))
					);

					expect(results.filter((line) => line === 'ok')).toHaveLength(1);
					for (const line of results.filter((result) => result !== 'ok')) {
						expect(line).toMatch(/^busy PGlite data directory race_\d_test is already open/);
					}
					// The winner's lock is in place and no takeover file is left behind.
					const winner = running[results.indexOf('ok')];
					expect(JSON.parse(readFileSync(lockPath, 'utf8')).pid).toBe(winner.pid);
					expect(existsSync(`${lockPath}.takeover`)).toBe(false);
				} finally {
					for (const child of running) {
						child.removeAllListeners('exit');
						child.kill('SIGKILL');
					}
				}
			}
		},
		OPEN_TIMEOUT
	);

	it('waits out a takeover file left by a dead process, then fails without touching the lock', async () => {
		const dataDir = join(root, 'interrupted_test');
		const lockPath = `${dataDir}.lock`;
		const stale = JSON.stringify({ pid: await deadPid(), startedAt: 'x', cwd: '/' });
		writeFileSync(lockPath, stale);
		writeFileSync(
			`${lockPath}.takeover`,
			JSON.stringify({ pid: await deadPid(), startedAt: 'x', cwd: '/' })
		);

		await expect(acquirePgliteLock(dataDir, { takeoverWaitMs: 100 })).rejects.toThrow(
			/interrupted_test is already open, or being taken over .*delete interrupted_test\.lock\.takeover/
		);
		expect(readFileSync(lockPath, 'utf8')).toBe(stale);
		expect(existsSync(dataDir)).toBe(false);

		// Once the leftover is removed, the stale lock is taken over normally.
		rmSync(`${lockPath}.takeover`);
		expect(await acquirePgliteLock(dataDir)).toBe(lockPath);
		expect(JSON.parse(readFileSync(lockPath, 'utf8')).pid).toBe(process.pid);
		expect(existsSync(`${lockPath}.takeover`)).toBe(false);
		rmSync(lockPath);
	});
});

describe('unsafe PGlite data directories', () => {
	it.each(['pglite:', 'pglite:.', 'pglite:./', 'pglite:/', 'pglite:..'])(
		'createDatabase(%j) rejects and writes nothing',
		async (url) => {
			const cwd = process.cwd();
			const before = { here: readdirSync(cwd).sort(), parent: readdirSync(dirname(cwd)).sort() };

			await expect(createDatabase(url, { quiet: true, autoMigrate: true })).rejects.toThrow(
				/dedicated subdirectory/
			);

			expect(readdirSync(cwd).sort()).toEqual(before.here);
			expect(readdirSync(dirname(cwd)).sort()).toEqual(before.parent);
			expect(existsSync(join(cwd, 'PG_VERSION'))).toBe(false);
		}
	);
});

describe('connect.ts keeps PGlite out of static module resolution', () => {
	const source = readFileSync(new URL('../lib/server/db/connect.ts', import.meta.url), 'utf8');
	const specifiers = {
		PGLITE: '@electric-sql/pglite',
		PGVECTOR: '@electric-sql/pglite-pgvector',
		DRIZZLE_PGLITE: 'drizzle-orm/pglite',
		DRIZZLE_MIGRATOR: 'drizzle-orm/migrator'
	};

	it('has no value import of a PGlite-side module', () => {
		const offending = source
			.split('\n')
			.filter((line) => /^import .*from '(@electric-sql\/pglite|drizzle-orm\/pglite)/.test(line))
			.filter((line) => !line.startsWith('import type '));
		expect(offending).toEqual([]);
	});

	it('runs PGlite migrations with its own runner, not drizzle-orm/pglite/migrator', () => {
		expect(source).not.toContain('drizzle-orm/pglite/migrator');
	});

	it('declares the four specifiers as plain string literal constants', () => {
		for (const [name, specifier] of Object.entries(specifiers)) {
			expect(source).toMatch(
				new RegExp(`^const ${name} = '${specifier.replace(/\//g, '\\/')}';$`, 'm')
			);
		}
	});

	it('only calls import() with those constants, marked @vite-ignore', () => {
		const calls = [...source.matchAll(/\bimport\(\s*([^)]*?)\s*\)/g)].map((match) =>
			match[1].replace(/\s+/g, ' ')
		);
		expect(calls.length).toBeGreaterThan(0);
		for (const argument of calls) {
			expect(argument).toMatch(
				/^\/\* @vite-ignore \*\/ (PGLITE|PGVECTOR|DRIZZLE_PGLITE|DRIZZLE_MIGRATOR)$/
			);
		}
		expect(new Set(calls.map((call) => call.split(' ').at(-1)))).toEqual(
			new Set(Object.keys(specifiers))
		);
	});

	it('imports ./schema only as a type, so the migration runner needs no env shim', () => {
		const schemaImports = source
			.split('\n')
			.filter((line) => /^import .*from '\.\/schema'/.test(line));
		expect(schemaImports.length).toBeGreaterThan(0);
		for (const line of schemaImports) {
			expect(line).toMatch(/^import type /);
		}
		expect(source).not.toMatch(/['"]\$env\//);
	});

	it('keeps db-guard.ts free of imports other than node:path', () => {
		const guard = readFileSync(new URL('../lib/server/db/db-guard.ts', import.meta.url), 'utf8');
		const sources = [...guard.matchAll(/^import\b[^;]*?from\s+'([^']+)'/gm)].map(
			(match) => match[1]
		);
		expect(sources).toEqual(['node:path']);
		expect(guard).not.toMatch(/\bimport\(/);
		expect(guard).not.toMatch(/['"]\$env\//);
	});

	it('never enables constant inlining in vite.config.ts', () => {
		const viteConfig = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');
		expect(viteConfig).not.toContain('inlineConst');
	});
});

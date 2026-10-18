import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	assertSafeDatabase,
	databaseNameFromUrl,
	DEV_OR_TEST_DB_NAME,
	isPgliteUrl,
	pgliteTarget,
	TEST_DB_NAME,
	UnsafePgliteDirectoryError
} from '../lib/server/db/db-guard';

const url = (name: string) => `postgres://moonday:secret@localhost:5433/${name}`;
type GuardEnv = {
	CI?: string;
	MOONDAY_ALLOW_NON_TEST_DB?: string;
	NODE_ENV?: string;
	APP_ENV?: string;
};
const testOpts = (env: GuardEnv = {}) => ({
	allow: TEST_DB_NAME,
	env,
	exemptInCi: true,
	purpose: 'tests'
});
const seedOpts = (env: GuardEnv = {}) => ({
	allow: DEV_OR_TEST_DB_NAME,
	env,
	exemptInCi: false,
	purpose: 'db:seed'
});

describe('databaseNameFromUrl', () => {
	it('extracts the name and returns null without a path', () => {
		expect(databaseNameFromUrl(url('moonday_goal_test'))).toBe('moonday_goal_test');
		expect(databaseNameFromUrl('postgres://moonday:moonday@localhost:5433')).toBeNull();
		expect(databaseNameFromUrl('postgres://moonday:moonday@localhost:5433/')).toBeNull();
		expect(databaseNameFromUrl('not a url')).toBeNull();
	});
});

describe('assertSafeDatabase', () => {
	it('passes a test database and rejects moonday locally', () => {
		expect(() => assertSafeDatabase(url('moonday_goal_test'), testOpts())).not.toThrow();
		expect(() => assertSafeDatabase(url('moonday'), testOpts())).toThrow(/"moonday"/);
	});

	it('exempts CI only when exemptInCi is set', () => {
		expect(() => assertSafeDatabase(url('moonday'), testOpts({ CI: 'true' }))).not.toThrow();
		expect(() => assertSafeDatabase(url('moonday'), seedOpts({ CI: 'true' }))).toThrow();
	});

	it('treats only CI=true or CI=1 as CI', () => {
		expect(() => assertSafeDatabase(url('moonday'), testOpts({ CI: '1' }))).not.toThrow();
		for (const CI of ['false', '0', '']) {
			expect(() => assertSafeDatabase(url('moonday'), testOpts({ CI }))).toThrow();
		}
	});

	it('honours the explicit override', () => {
		expect(() =>
			assertSafeDatabase(url('moonday'), seedOpts({ MOONDAY_ALLOW_NON_TEST_DB: '1' }))
		).not.toThrow();
	});

	it('distinguishes the dev-or-test preset from the test preset', () => {
		expect(() => assertSafeDatabase(url('moonday_dev'), seedOpts())).not.toThrow();
		expect(() => assertSafeDatabase(url('moonday_dev'), testOpts())).toThrow();
	});

	it.each(['latest', 'testing', 'contest'])('rejects %s (anchored match)', (name) => {
		expect(() => assertSafeDatabase(url(name), testOpts())).toThrow();
	});

	it('throws when the URL has no database path', () => {
		expect(() =>
			assertSafeDatabase('postgres://moonday:moonday@localhost:5433', testOpts())
		).toThrow(/no database|none/);
	});

	it('does not throw for an undefined URL and never leaks credentials', () => {
		expect(() => assertSafeDatabase(undefined, testOpts())).not.toThrow();
		try {
			assertSafeDatabase(url('moonday'), testOpts());
		} catch (error) {
			expect((error as Error).message).not.toContain('secret');
		}
	});
});

describe('pglite URLs', () => {
	it('detects and parses pglite targets', () => {
		expect(isPgliteUrl('pglite:memory')).toBe(true);
		expect(isPgliteUrl(url('moonday'))).toBe(false);
		expect(pgliteTarget('pglite:memory')).toEqual({ memory: true });
		expect(pgliteTarget('pglite:memory://')).toEqual({ memory: true });
		expect(pgliteTarget('pglite:./.pglite/dev/')).toEqual({
			memory: false,
			dataDir: resolve(process.cwd(), '.pglite/dev')
		});
		expect(pgliteTarget('pglite://./.pglite/dev')).toEqual({
			memory: false,
			dataDir: resolve(process.cwd(), '.pglite/dev')
		});
		expect(pgliteTarget('pglite:/abs/dir')).toEqual({ memory: false, dataDir: '/abs/dir' });
	});

	it('names the database by data directory basename', () => {
		expect(databaseNameFromUrl('pglite:./.pglite/dev')).toBe('dev');
		expect(databaseNameFromUrl('pglite:./.pglite/dev/')).toBe('dev');
		expect(databaseNameFromUrl('pglite:./.pglite/dev//')).toBe('dev');
		expect(databaseNameFromUrl('pglite:memory')).toBe('memory');
		expect(databaseNameFromUrl('pglite:')).toBeNull();
	});

	it('applies the presets to the directory name', () => {
		expect(() => assertSafeDatabase('pglite:./.pglite/dev', seedOpts())).not.toThrow();
		expect(() => assertSafeDatabase('pglite:./.pglite/dev/', seedOpts())).not.toThrow();
		expect(() => assertSafeDatabase('pglite:./.pglite/dev', testOpts())).toThrow(/"dev"/);
		expect(() => assertSafeDatabase('pglite:./.pglite/test', testOpts())).not.toThrow();
		expect(() => assertSafeDatabase('pglite:./.pglite/test', seedOpts())).not.toThrow();
		expect(() => assertSafeDatabase('pglite:/tmp/x/moonday_test', testOpts())).not.toThrow();
		expect(() => assertSafeDatabase('pglite:/tmp/moonday-data', testOpts())).toThrow();
		expect(() => assertSafeDatabase('pglite:/tmp/moonday-data', seedOpts())).toThrow();
	});

	it('always allows in-memory pglite outside production and staging', () => {
		expect(() => assertSafeDatabase('pglite:memory', testOpts())).not.toThrow();
		expect(() => assertSafeDatabase('pglite:memory', seedOpts())).not.toThrow();
	});

	it.each(['pglite:memory', 'pglite:./.pglite/dev'])(
		'refuses %s in production and staging, ahead of every override',
		(target) => {
			const refusal = /PGlite URLs are not allowed in production or staging/;
			const envs: GuardEnv[] = [{ NODE_ENV: 'production' }, { APP_ENV: 'staging' }];
			for (const base of envs) {
				for (const extra of [{}, { MOONDAY_ALLOW_NON_TEST_DB: '1' }, { CI: 'true' }]) {
					for (const opts of [testOpts, seedOpts]) {
						const options = { ...opts({ ...base, ...extra }), exemptInCi: true };
						expect(() => assertSafeDatabase(target, options)).toThrow(refusal);
					}
				}
			}
		}
	);

	it('does not refuse postgres URLs in production or staging on that basis', () => {
		expect(() =>
			assertSafeDatabase(url('moonday_goal_test'), testOpts({ NODE_ENV: 'production' }))
		).not.toThrow();
		expect(() =>
			assertSafeDatabase(
				url('moonday'),
				testOpts({ APP_ENV: 'staging', MOONDAY_ALLOW_NON_TEST_DB: '1' })
			)
		).not.toThrow();
	});

	it('honours the override and CI exemption for non-production pglite directories', () => {
		expect(() =>
			assertSafeDatabase('pglite:/tmp/moonday-data', seedOpts({ MOONDAY_ALLOW_NON_TEST_DB: '1' }))
		).not.toThrow();
		expect(() =>
			assertSafeDatabase('pglite:/tmp/moonday-data', testOpts({ CI: 'true' }))
		).not.toThrow();
	});

	it('never leaks paths beyond the directory name or credentials', () => {
		for (const target of ['pglite:/tmp/secret-place/moonday-data', 'pglite:./.pglite/dev']) {
			try {
				assertSafeDatabase(target, testOpts());
			} catch (error) {
				expect((error as Error).message).not.toContain(target);
				expect((error as Error).message).not.toContain('secret-place');
			}
		}
		expect.hasAssertions();
	});
});

describe('unsafe pglite data directories', () => {
	const cwd = process.cwd();
	const unsafe = [
		'pglite:',
		'pglite://',
		'pglite:.',
		'pglite:./',
		'pglite:.//',
		'pglite:/',
		'pglite:///',
		'pglite:..',
		'pglite:../',
		`pglite:${cwd}`,
		`pglite:${cwd}/`,
		`pglite:${dirname(cwd)}`
	];

	it.each(unsafe)('pgliteTarget throws a clear error for %j', (target) => {
		expect(() => pgliteTarget(target)).toThrow(UnsafePgliteDirectoryError);
		expect(() => pgliteTarget(target)).toThrow(/dedicated subdirectory/);
	});

	it.each(unsafe)('databaseNameFromUrl returns null for %j', (target) => {
		expect(databaseNameFromUrl(target)).toBeNull();
	});

	it.each(unsafe)('assertSafeDatabase refuses %j under every preset and override', (target) => {
		const envs: GuardEnv[] = [{}, { MOONDAY_ALLOW_NON_TEST_DB: '1' }, { CI: 'true' }];
		for (const env of envs) {
			for (const opts of [testOpts, seedOpts]) {
				const options = { ...opts(env), exemptInCi: true };
				expect(() => assertSafeDatabase(target, options)).toThrow(
					/^Refusing to run .*dedicated subdirectory/
				);
			}
		}
	});

	it('never echoes the URL or the resolved path', () => {
		for (const target of unsafe) {
			try {
				pgliteTarget(target);
			} catch (error) {
				expect((error as Error).message).not.toContain('pglite:');
				expect((error as Error).message).not.toContain(cwd);
			}
			try {
				assertSafeDatabase(target, testOpts());
			} catch (error) {
				expect((error as Error).message).not.toContain('pglite:');
				expect((error as Error).message).not.toContain(cwd);
			}
		}
		expect.hasAssertions();
	});

	it('still accepts a dedicated subdirectory and a sibling of the working directory', () => {
		expect(pgliteTarget('pglite:./.pglite/dev')).toEqual({
			memory: false,
			dataDir: resolve(cwd, '.pglite/dev')
		});
		expect(pgliteTarget(`pglite:${cwd}-pglite/dev`)).toEqual({
			memory: false,
			dataDir: `${cwd}-pglite/dev`
		});
		expect(pgliteTarget('pglite:memory')).toEqual({ memory: true });
	});
});

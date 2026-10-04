import { describe, expect, it } from 'vitest';
import {
	assertSafeDatabase,
	databaseNameFromUrl,
	DEV_OR_TEST_DB_NAME,
	TEST_DB_NAME
} from '../lib/server/db/db-guard';

const url = (name: string) => `postgres://moonday:secret@localhost:5433/${name}`;
const testOpts = (env: { CI?: string; MOONDAY_ALLOW_NON_TEST_DB?: string } = {}) => ({
	allow: TEST_DB_NAME,
	env,
	exemptInCi: true,
	purpose: 'tests'
});
const seedOpts = (env: { CI?: string; MOONDAY_ALLOW_NON_TEST_DB?: string } = {}) => ({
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

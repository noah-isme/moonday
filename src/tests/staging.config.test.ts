import { describe, expect, it } from 'vitest';
import {
	inspectStagingConfiguration,
	StagingConfigurationError,
	validateStagingConfiguration
} from '../lib/server/config';

const validStagingEnvironment = {
	APP_ENV: 'staging',
	NODE_ENV: 'production',
	HOST: '127.0.0.1',
	PORT: '3000',
	ORIGIN: 'https://moonday-staging.example.ts.net',
	DATABASE_URL: 'postgresql://runtime:runtime-password@db.example.test/moonday?sslmode=verify-full',
	MIGRATION_DATABASE_URL:
		'postgresql://migrator:migrator-password@db.example.test/moonday?sslmode=verify-full',
	ENCRYPTION_KEY: '01234567890123456789012345678901',
	DEFAULT_AI_PROVIDER: 'groq',
	DEFAULT_AI_MODEL: 'openai/gpt-oss-20b',
	GROQ_API_KEY: 'provider-secret'
};

describe('staging deployment configuration validation', () => {
	it('accepts a complete private staging configuration', () => {
		expect(() => validateStagingConfiguration({ source: validStagingEnvironment })).not.toThrow();
		expect(inspectStagingConfiguration({ source: validStagingEnvironment })).toEqual([]);
	});

	it('keeps development configuration usable without staging-only values', () => {
		expect(() => validateStagingConfiguration({ source: {} })).toThrow(StagingConfigurationError);
	});

	it('reports all unsafe deployment boundaries without exposing secret values', () => {
		const source = {
			...validStagingEnvironment,
			APP_ENV: 'production',
			NODE_ENV: 'development',
			HOST: '0.0.0.0',
			PORT: '70000',
			ORIGIN: 'http://staging.example.test?secret=query',
			DATABASE_URL: 'not-a-database-url',
			MIGRATION_DATABASE_URL: 'not-a-database-url',
			ENCRYPTION_KEY: 'short-key',
			DEFAULT_AI_PROVIDER: 'groq',
			GROQ_API_KEY: ''
		};

		const issues = inspectStagingConfiguration({ source });
		const codes = issues.map((entry) => entry.code);
		expect(codes).toEqual(
			expect.arrayContaining([
				'APP_ENV',
				'NODE_ENV',
				'HOST',
				'PORT',
				'ORIGIN',
				'DATABASE_URL',
				'DATABASE_TLS',
				'DATABASE_ROLE_SEPARATION',
				'ENCRYPTION_KEY',
				'PROVIDER_CREDENTIALS'
			])
		);

		try {
			validateStagingConfiguration({ source });
			expect.fail('expected staging validation to fail');
		} catch (error) {
			expect(error).toBeInstanceOf(StagingConfigurationError);
			const message = error instanceof Error ? error.message : String(error);
			expect(message).not.toContain('runtime-password');
			expect(message).not.toContain('provider-secret');
			expect(message).not.toContain('short-key');
		}
	});

	it('rejects invalid provider and model settings before deployment', () => {
		const issues = inspectStagingConfiguration({
			source: {
				...validStagingEnvironment,
				DEFAULT_AI_PROVIDER: 'unknown-provider',
				DEFAULT_AI_MODEL: 'model\nwith-control'
			}
		});

		expect(issues.filter((entry) => entry.code === 'PROVIDER_CONFIGURATION')).toHaveLength(1);
	});

	it('requires a configured transformer cache to be writable when supplied', () => {
		const source = { ...validStagingEnvironment, MOONDAY_TRANSFORMERS_CACHE: '/var/cache/moonday' };

		expect(
			inspectStagingConfiguration({ source, isWritableDirectory: () => false }).map(
				(entry) => entry.code
			)
		).toContain('TRANSFORMERS_CACHE');
		expect(inspectStagingConfiguration({ source, isWritableDirectory: () => true })).toEqual([]);
	});

	it('uses the portable default directory check under Bun and Node', () => {
		expect(
			inspectStagingConfiguration({
				source: { ...validStagingEnvironment, MOONDAY_TRANSFORMERS_CACHE: process.cwd() }
			})
		).toEqual([]);
	});

	it('counts encryption key bytes rather than JavaScript characters', () => {
		const issues = inspectStagingConfiguration({
			source: { ...validStagingEnvironment, ENCRYPTION_KEY: `${'é'.repeat(15)}a` }
		});

		expect(issues.map((entry) => entry.code)).toContain('ENCRYPTION_KEY');
	});

	it('rejects database URLs that explicitly disable TLS', () => {
		const issues = inspectStagingConfiguration({
			source: {
				...validStagingEnvironment,
				DATABASE_URL:
					'postgresql://runtime:runtime-password@db.example.test/moonday?sslmode=disable'
			}
		});

		expect(issues.map((entry) => entry.code)).toContain('DATABASE_TLS');
	});
});

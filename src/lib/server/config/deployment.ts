import { accessSync, constants as fsConstants, statSync } from 'node:fs';
import type { AIProviderName } from '../ai/types';
import { PROVIDER_API_KEY_ENV_KEYS } from './constants';
import { getRuntimeEnvironment } from './runtime';
import { loadConfig } from './index';
import type { ConfigSource, MoondayConfig } from './types';

export type StagingConfigurationIssueCode =
	| 'APP_ENV'
	| 'NODE_ENV'
	| 'HOST'
	| 'PORT'
	| 'ORIGIN'
	| 'DATABASE_URL'
	| 'MIGRATION_DATABASE_URL'
	| 'DATABASE_TLS'
	| 'DATABASE_ROLE_SEPARATION'
	| 'ENCRYPTION_KEY'
	| 'PROVIDER_CONFIGURATION'
	| 'PROVIDER_CREDENTIALS'
	| 'TRANSFORMERS_CACHE';

export type StagingConfigurationIssue = Readonly<{
	code: StagingConfigurationIssueCode;
	message: string;
}>;

export class StagingConfigurationError extends Error {
	readonly code = 'INVALID_STAGING_CONFIGURATION' as const;
	readonly issues: readonly StagingConfigurationIssue[];

	constructor(issues: readonly StagingConfigurationIssue[]) {
		super(`Staging configuration is invalid (${issues.map((issue) => issue.code).join(', ')}).`);
		this.name = 'StagingConfigurationError';
		this.issues = issues;
	}
}

export type StagingConfigurationOptions = Readonly<{
	source?: ConfigSource;
	/** Test seam; production uses a real directory and write-access check. */
	isWritableDirectory?: (path: string) => boolean;
}>;

const REQUIRED_LOOPBACK_HOST = '127.0.0.1';
const REQUIRED_STAGING_PORT = '3000';

function value(source: ConfigSource, key: string): string | undefined {
	const candidate = source[key];
	if (typeof candidate !== 'string') return undefined;
	const trimmed = candidate.trim();
	return trimmed || undefined;
}

function exactValue(source: ConfigSource, key: string): string | undefined {
	const candidate = source[key];
	return typeof candidate === 'string' && candidate.length > 0 ? candidate : undefined;
}

function issue(code: StagingConfigurationIssueCode, message: string): StagingConfigurationIssue {
	return { code, message };
}

function parsePostgresUrl(candidate: string | undefined): URL | undefined {
	if (!candidate) return undefined;
	try {
		const parsed = new URL(candidate);
		if (
			(parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') ||
			!parsed.hostname
		) {
			return undefined;
		}
		return parsed;
	} catch {
		return undefined;
	}
}

function hasTlsSetting(parsed: URL | undefined): boolean {
	if (!parsed) return false;
	const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
	return (
		['require', 'verify-ca', 'verify-full'].includes(sslMode ?? '') ||
		['true', '1'].includes(parsed.searchParams.get('ssl')?.toLowerCase() ?? '')
	);
}

function isHttpsOrigin(candidate: string | undefined): boolean {
	if (!candidate) return false;

	try {
		const parsed = new URL(candidate);
		return (
			parsed.protocol === 'https:' &&
			Boolean(parsed.hostname) &&
			parsed.pathname === '/' &&
			!parsed.username &&
			!parsed.password &&
			!parsed.search &&
			!parsed.hash
		);
	} catch {
		return false;
	}
}

function isExactByteLength(valueToCheck: string | undefined, byteLength: number): boolean {
	if (!valueToCheck || valueToCheck.trim() !== valueToCheck) return false;
	return new TextEncoder().encode(valueToCheck).byteLength === byteLength;
}

function defaultWritableDirectoryCheck(path: string): boolean {
	try {
		if (!statSync(path).isDirectory()) return false;
		// Node returns undefined while Bun returns null from accessSync on
		// success; the absence of an exception is the portable signal.
		accessSync(path, fsConstants.W_OK);
		return true;
	} catch {
		return false;
	}
}

function addProviderIssues(
	issues: StagingConfigurationIssue[],
	source: ConfigSource,
	config: MoondayConfig | undefined
): void {
	if (!config) return;

	const provider: AIProviderName = config.ai.defaultProvider;
	const providerConfig = config.ai.providers[provider];
	if (!providerConfig?.model) {
		issues.push(issue('PROVIDER_CONFIGURATION', 'The selected provider model is not configured.'));
	}

	const hasCredential = PROVIDER_API_KEY_ENV_KEYS[provider].some((key) =>
		Boolean(value(source, key))
	);
	if (!hasCredential && !providerConfig?.apiKey) {
		issues.push(
			issue('PROVIDER_CREDENTIALS', 'Credentials for the selected AI provider are not configured.')
		);
	}
}

/**
 * Inspect the values required by the private VPS staging profile.
 *
 * This deliberately validates configuration, not remote provider availability.
 * A provider model catalog/doctor check remains the right place to detect a
 * retired model, billing failure, or an outage without making deployment
 * validation depend on a paid network request.
 */
export function inspectStagingConfiguration(
	options: StagingConfigurationOptions = {}
): readonly StagingConfigurationIssue[] {
	const source = options.source ?? getRuntimeEnvironment();
	const issues: StagingConfigurationIssue[] = [];

	if (exactValue(source, 'APP_ENV') !== 'staging') {
		issues.push(issue('APP_ENV', 'APP_ENV must be exactly "staging".'));
	}
	if (exactValue(source, 'NODE_ENV') !== 'production') {
		issues.push(issue('NODE_ENV', 'NODE_ENV must be exactly "production".'));
	}
	if (exactValue(source, 'HOST') !== REQUIRED_LOOPBACK_HOST) {
		issues.push(issue('HOST', `HOST must be exactly ${REQUIRED_LOOPBACK_HOST}.`));
	}

	const port = value(source, 'PORT');
	if (port !== REQUIRED_STAGING_PORT) {
		issues.push(
			issue('PORT', `PORT must be exactly ${REQUIRED_STAGING_PORT} for the staging unit.`)
		);
	}

	if (!isHttpsOrigin(value(source, 'ORIGIN'))) {
		issues.push(
			issue('ORIGIN', 'ORIGIN must be an HTTPS origin without credentials or query data.')
		);
	}

	const runtimeDatabaseUrl = value(source, 'DATABASE_URL');
	const migrationDatabaseUrl = value(source, 'MIGRATION_DATABASE_URL');
	const runtimeDatabase = parsePostgresUrl(runtimeDatabaseUrl);
	const migrationDatabase = parsePostgresUrl(migrationDatabaseUrl);
	if (!runtimeDatabase) {
		issues.push(issue('DATABASE_URL', 'DATABASE_URL must be a valid PostgreSQL URL.'));
	}
	if (!migrationDatabase) {
		issues.push(
			issue('MIGRATION_DATABASE_URL', 'MIGRATION_DATABASE_URL must be a valid PostgreSQL URL.')
		);
	}
	if (!hasTlsSetting(runtimeDatabase) || !hasTlsSetting(migrationDatabase)) {
		issues.push(
			issue('DATABASE_TLS', 'DATABASE_URL and MIGRATION_DATABASE_URL must request PostgreSQL TLS.')
		);
	}
	if (runtimeDatabaseUrl && migrationDatabaseUrl && runtimeDatabaseUrl === migrationDatabaseUrl) {
		issues.push(
			issue(
				'DATABASE_ROLE_SEPARATION',
				'DATABASE_URL and MIGRATION_DATABASE_URL must use separate database roles.'
			)
		);
	} else if (
		runtimeDatabase?.username &&
		migrationDatabase?.username &&
		runtimeDatabase.username === migrationDatabase.username
	) {
		issues.push(
			issue(
				'DATABASE_ROLE_SEPARATION',
				'DATABASE_URL and MIGRATION_DATABASE_URL must use separate database roles.'
			)
		);
	}

	if (!isExactByteLength(exactValue(source, 'ENCRYPTION_KEY'), 32)) {
		issues.push(issue('ENCRYPTION_KEY', 'ENCRYPTION_KEY must be exactly 32 bytes.'));
	}

	let config: MoondayConfig | undefined;
	try {
		config = loadConfig(source);
	} catch {
		issues.push(
			issue('PROVIDER_CONFIGURATION', 'The default AI provider or model configuration is invalid.')
		);
	}
	addProviderIssues(issues, source, config);

	const transformerCache = value(source, 'MOONDAY_TRANSFORMERS_CACHE');
	if (transformerCache) {
		const check = options.isWritableDirectory ?? defaultWritableDirectoryCheck;
		if (!check(transformerCache)) {
			issues.push(
				issue('TRANSFORMERS_CACHE', 'MOONDAY_TRANSFORMERS_CACHE must be a writable directory.')
			);
		}
	}

	return issues;
}

/**
 * Validate staging configuration for a deployment boundary.
 *
 * The function throws only safe, operator-actionable issue codes/messages;
 * secret values and raw provider/database errors never enter the exception.
 */
export function validateStagingConfiguration(options: StagingConfigurationOptions = {}): void {
	const issues = inspectStagingConfiguration(options);
	if (issues.length > 0) throw new StagingConfigurationError(issues);
}

export const STAGING_LOOPBACK_HOST = REQUIRED_LOOPBACK_HOST;
export const STAGING_PORT = REQUIRED_STAGING_PORT;

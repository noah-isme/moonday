import type { AIProviderName } from '../ai/types';
import {
	AI_PROVIDER_NAMES,
	DEFAULT_AI_PROVIDER,
	DEFAULT_PROVIDER_BASE_URLS,
	DEFAULT_PROVIDER_MODELS,
	LEGACY_MODEL_FALLBACKS,
	PROVIDER_API_KEY_ENV_KEYS,
	PROVIDER_BASE_URL_ENV_KEYS,
	PROVIDER_MODEL_ENV_KEYS
} from './constants';
import type { ConfigSource, MoondayConfig } from './types';
import { getRuntimeEnvironment } from './runtime';
import { redactSensitiveText } from '../security/redaction';

export { getRuntimeEnvironment } from './runtime';

export * from './constants';
export * from './catalog';
export type * from './types';
export {
	inspectStagingConfiguration,
	STAGING_LOOPBACK_HOST,
	STAGING_PORT,
	StagingConfigurationError,
	validateStagingConfiguration
} from './deployment';
export type {
	StagingConfigurationIssue,
	StagingConfigurationIssueCode,
	StagingConfigurationOptions
} from './deployment';

export type ConfigErrorCode = 'INVALID_DEFAULT_PROVIDER' | 'INVALID_MODEL';

/** A local configuration error, distinct from a remote provider failure. */
export class MoondayConfigError extends Error {
	readonly code: ConfigErrorCode;

	constructor(code: ConfigErrorCode, message: string) {
		super(message);
		this.name = 'MoondayConfigError';
		this.code = code;
	}
}

function read(source: ConfigSource, key: string): string | undefined {
	const value = source[key];
	if (typeof value !== 'string') return undefined;
	const trimmed = value.trim();
	return trimmed || undefined;
}

function processEnvironment(): ConfigSource {
	return typeof process === 'undefined' ? {} : process.env;
}

function readFirst(source: ConfigSource, keys: readonly string[]): string | undefined {
	for (const key of keys) {
		const value = read(source, key);
		if (value) return value;
	}
	return undefined;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
	if (!value) return fallback;
	if (['false', '0', 'off', 'no'].includes(value.toLowerCase())) return false;
	if (['true', '1', 'on', 'yes'].includes(value.toLowerCase())) return true;
	return fallback;
}

function isAIProviderName(value: string): value is AIProviderName {
	return (AI_PROVIDER_NAMES as readonly string[]).includes(value);
}

function validateModel(provider: AIProviderName, model: string, sourceKey: string): string {
	const containsControlCharacter = [...model].some((character) => {
		const code = character.charCodeAt(0);
		return code <= 0x1f || code === 0x7f;
	});
	if (!model || model.length > 200 || containsControlCharacter) {
		throw new MoondayConfigError(
			'INVALID_MODEL',
			`${sourceKey} must be a single-line model identifier for ${provider}.`
		);
	}
	return model;
}

/** Validate a runtime model override before it reaches a provider request. */
export function validateModelIdentifier(
	provider: AIProviderName,
	model: string,
	sourceKey = 'model override'
): string {
	return validateModel(provider, model.trim(), sourceKey);
}

function resolveModel(
	provider: AIProviderName,
	model: string,
	sourceKey: string,
	warnings: string[]
): string {
	const validModel = validateModel(provider, model, sourceKey);
	const replacement = LEGACY_MODEL_FALLBACKS[provider]?.[validModel];
	if (!replacement) return validModel;

	warnings.push(
		`${sourceKey}=${validModel} is no longer available for ${provider}; using ${replacement}. Update the environment file to make this explicit.`
	);
	return replacement;
}

function providerModel(
	source: ConfigSource,
	provider: AIProviderName,
	defaultProvider: AIProviderName,
	defaultModel: string,
	warnings: string[]
): string {
	if (provider === defaultProvider) return defaultModel;

	const sourceKey = PROVIDER_MODEL_ENV_KEYS[provider];
	const configuredModel = read(source, sourceKey);
	return resolveModel(
		provider,
		configuredModel || DEFAULT_PROVIDER_MODELS[provider],
		sourceKey,
		warnings
	);
}

function providerBaseUrl(source: ConfigSource, provider: AIProviderName): string {
	return (
		read(source, PROVIDER_BASE_URL_ENV_KEYS[provider]) || DEFAULT_PROVIDER_BASE_URLS[provider]
	).replace(/\/$/, '');
}

/**
 * Parse host-provided environment values into one framework-neutral snapshot.
 * The optional source is the adapter seam: SvelteKit, Bun, tests, and future
 * runtimes can all provide the same simple string map without importing one
 * another's environment modules.
 */
export function loadConfig(source: ConfigSource = processEnvironment()): MoondayConfig {
	const rawProvider = read(source, 'DEFAULT_AI_PROVIDER')?.toLowerCase();
	if (rawProvider && !isAIProviderName(rawProvider)) {
		throw new MoondayConfigError(
			'INVALID_DEFAULT_PROVIDER',
			`DEFAULT_AI_PROVIDER="${redactSensitiveText(rawProvider)}" is unsupported. Choose one of: ${AI_PROVIDER_NAMES.join(', ')}.`
		);
	}

	const defaultProvider: AIProviderName = rawProvider
		? (rawProvider as AIProviderName)
		: DEFAULT_AI_PROVIDER;
	const configuredDefaultModel = read(source, 'DEFAULT_AI_MODEL');
	const providerDefaultModel = read(source, PROVIDER_MODEL_ENV_KEYS[defaultProvider]);
	const defaultModelSource = configuredDefaultModel
		? 'DEFAULT_AI_MODEL'
		: providerDefaultModel
			? PROVIDER_MODEL_ENV_KEYS[defaultProvider]
			: 'DEFAULT_AI_MODEL';
	const warnings: string[] = [];
	const defaultModel = resolveModel(
		defaultProvider,
		configuredDefaultModel || providerDefaultModel || DEFAULT_PROVIDER_MODELS[defaultProvider],
		defaultModelSource,
		warnings
	);

	const providers = {} as Record<AIProviderName, MoondayConfig['ai']['providers'][AIProviderName]>;
	for (const provider of AI_PROVIDER_NAMES) {
		providers[provider] = {
			apiKey: readFirst(source, PROVIDER_API_KEY_ENV_KEYS[provider]),
			baseUrl: providerBaseUrl(source, provider),
			model:
				provider === defaultProvider
					? defaultModel
					: providerModel(source, provider, defaultProvider, defaultModel, warnings)
		};
	}

	return {
		app: {
			name: read(source, 'APP_NAME') || 'MOONDAY',
			environment: read(source, 'APP_ENV') || 'development'
		},
		ai: {
			defaultProvider,
			defaultModel,
			providers
		},
		features: {
			memoryExtraction: parseBoolean(read(source, 'ENABLE_MEMORY_EXTRACTION'), true),
			vectorSearch: parseBoolean(read(source, 'ENABLE_VECTOR_SEARCH'), true),
			voice: parseBoolean(read(source, 'ENABLE_VOICE_FEATURES'), true)
		},
		warnings
	};
}

/** Alias for callers that prefer an explicit getter name. */
export function getConfig(): MoondayConfig {
	return loadConfig(getRuntimeEnvironment());
}

import type { AIProviderName } from '../ai/types';
import {
	DEFAULT_AI_MODEL as SHARED_DEFAULT_AI_MODEL,
	DEFAULT_AI_PROVIDER as SHARED_DEFAULT_AI_PROVIDER,
	DEFAULT_PROVIDER_MODELS as SHARED_DEFAULT_PROVIDER_MODELS,
	PROVIDER_NAMES as SHARED_PROVIDER_NAMES
} from '../../config/provider-defaults';

export const AI_PROVIDER_NAMES = SHARED_PROVIDER_NAMES satisfies readonly AIProviderName[];
export const PROVIDER_FALLBACK_ORDER: readonly AIProviderName[] = [
	'groq',
	'kiwi',
	'deepseek',
	'claude'
];

/** The operationally supported default for local development and the CLI. */
export const DEFAULT_AI_PROVIDER: AIProviderName = SHARED_DEFAULT_AI_PROVIDER;
export const DEFAULT_AI_MODEL = SHARED_DEFAULT_AI_MODEL;

export const DEFAULT_PROVIDER_MODELS: Record<AIProviderName, string> = {
	...SHARED_DEFAULT_PROVIDER_MODELS
};

export const DEFAULT_PROVIDER_BASE_URLS: Record<AIProviderName, string> = {
	deepseek: 'https://api.deepseek.com',
	claude: 'https://api.anthropic.com',
	groq: 'https://api.groq.com/openai/v1',
	kiwi: 'https://api.kiwillm.in/v1'
};

export const PROVIDER_MODEL_ENV_KEYS: Record<AIProviderName, string> = {
	deepseek: 'DEEPSEEK_MODEL',
	claude: 'CLAUDE_MODEL',
	groq: 'GROQ_MODEL',
	kiwi: 'KIWI_MODEL'
};

export const PROVIDER_BASE_URL_ENV_KEYS: Record<AIProviderName, string> = {
	deepseek: 'DEEPSEEK_BASE_URL',
	claude: 'ANTHROPIC_BASE_URL',
	groq: 'GROQ_BASE_URL',
	kiwi: 'KIWI_BASE_URL'
};

export const PROVIDER_API_KEY_ENV_KEYS: Record<AIProviderName, readonly string[]> = {
	deepseek: ['DEEPSEEK_API_KEY'],
	claude: ['ANTHROPIC_API_KEY'],
	groq: ['GROQ_API_KEY'],
	kiwi: ['KIWI_API_KEY', 'KIWILLM_API_KEY']
};

/**
 * A narrow compatibility migration for a model removed by Groq. This is kept
 * in configuration so old local .env files remain usable without changing the
 * selected provider or hiding a provider switch in the router.
 */
export const LEGACY_MODEL_FALLBACKS: Partial<Record<AIProviderName, Record<string, string>>> = {
	deepseek: {
		'deepseek-chat': 'deepseek-v4-flash'
	},
	claude: {
		'claude-3-5-sonnet-latest': 'claude-sonnet-5'
	},
	groq: {
		'llama-3.3-70b-versatile': DEFAULT_AI_MODEL
	}
};

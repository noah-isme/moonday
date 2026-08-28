import type { AIProviderName } from '../ai/types';
import { DEFAULT_PROVIDER_MODELS } from './constants';

export type ProviderModelCatalogKind = 'openai-compatible' | 'anthropic' | 'unsupported';

export type ProviderCatalogEntry = Readonly<{
	displayName: string;
	defaultModel: string;
	modelListKind: ProviderModelCatalogKind;
	modelListPath?: string;
	/** Optional verified model-window metadata; unknown values stay conservative. */
	modelContextTokens?: Readonly<Record<string, number>>;
}>;

/**
 * Safe provider metadata shared by routing, diagnostics, and future context
 * budgeting. It describes only documented, non-generation model-list APIs.
 */
export const PROVIDER_CATALOG: Record<AIProviderName, ProviderCatalogEntry> = {
	deepseek: {
		displayName: 'DeepSeek',
		defaultModel: DEFAULT_PROVIDER_MODELS.deepseek,
		modelListKind: 'openai-compatible',
		modelListPath: '/models'
	},
	claude: {
		displayName: 'Claude',
		defaultModel: DEFAULT_PROVIDER_MODELS.claude,
		modelListKind: 'anthropic',
		modelListPath: '/v1/models'
	},
	groq: {
		displayName: 'Groq',
		defaultModel: DEFAULT_PROVIDER_MODELS.groq,
		modelListKind: 'openai-compatible',
		modelListPath: '/models',
		modelContextTokens: {
			// Documented by Groq for openai/gpt-oss-20b. Unknown models remain
			// conservative instead of inheriting this window.
			'openai/gpt-oss-20b': 131_072
		}
	},
	kiwi: {
		displayName: 'Kiwi',
		defaultModel: DEFAULT_PROVIDER_MODELS.kiwi,
		modelListKind: 'unsupported'
	}
};

/** Returns only explicitly verified context-window metadata. */
export function getKnownModelContextTokens(
	provider: AIProviderName,
	model: string
): number | undefined {
	return PROVIDER_CATALOG[provider].modelContextTokens?.[model];
}

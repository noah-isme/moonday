import type { AIProviderName } from '../ai/types';

/** A runtime environment source supplied by a host adapter or process. */
export type ConfigSource = Readonly<Record<string, string | undefined>>;

export type AIProviderConfig = {
	apiKey?: string;
	baseUrl: string;
	model: string;
};

export type MoondayConfig = {
	app: {
		name: string;
		environment: string;
	};
	ai: {
		defaultProvider: AIProviderName;
		defaultModel: string;
		providers: Record<AIProviderName, AIProviderConfig>;
	};
	features: {
		memoryExtraction: boolean;
		vectorSearch: boolean;
		voice: boolean;
	};
	/** Non-secret configuration migrations or normalization notices. */
	warnings: string[];
};

import {
	DEFAULT_PROVIDER_MODELS,
	getConfig,
	PROVIDER_FALLBACK_ORDER,
	validateModelIdentifier,
	type MoondayConfig
} from '../config';
import {
	DEFAULT_CHAT_EXECUTION_CONTEXT,
	assertToolRequestAllowed,
	type ExecutionContext
} from '../capabilities';
import { isAIProviderError, normalizeProviderError } from './errors';
import { logWarn } from '../logging';
import { ClaudeProvider } from './providers/claude';
import { DeepSeekProvider } from './providers/deepseek';
import { GroqProvider } from './providers/groq';
import { KiwiProvider } from './providers/kiwi';
import type {
	AIProvider,
	AIProviderName,
	GenerateChatOptions,
	GenerateChatResult,
	ChatStreamChunk
} from './types';

export type RoutingTaskType =
	| 'daily_chat'
	| 'conversation_title'
	| 'memory_extract'
	| 'reflection_deep'
	| 'emotional_reason'
	| 'fallback';

export class AIRouter {
	private providers: Record<AIProviderName, AIProvider>;
	private routes: Record<RoutingTaskType, { provider: AIProviderName; model: string }>;
	private config: MoondayConfig;

	constructor(
		customRoutes?: Partial<Record<RoutingTaskType, { provider: AIProviderName; model: string }>>,
		config: MoondayConfig = getConfig()
	) {
		this.config = config;
		this.providers = {
			claude: new ClaudeProvider(config),
			deepseek: new DeepSeekProvider(config),
			groq: new GroqProvider(config),
			kiwi: new KiwiProvider(config)
		};

		this.routes = {
			daily_chat: { provider: config.ai.defaultProvider, model: config.ai.defaultModel },
			conversation_title: { provider: config.ai.defaultProvider, model: config.ai.defaultModel },
			memory_extract: { provider: config.ai.defaultProvider, model: config.ai.defaultModel },
			reflection_deep: {
				provider: 'claude',
				model: config.ai.providers.claude.model
			},
			emotional_reason: {
				provider: 'claude',
				model: config.ai.providers.claude.model
			},
			fallback: { provider: config.ai.defaultProvider, model: config.ai.defaultModel }
		};

		if (customRoutes) {
			for (const key of Object.keys(customRoutes) as RoutingTaskType[]) {
				if (customRoutes[key]) {
					this.routes[key] = customRoutes[key]!;
				}
			}
		}
	}

	route(taskType: RoutingTaskType): { provider: AIProviderName; model: string } {
		const r = this.routes[taskType] || this.routes['fallback'];
		return { ...r };
	}

	updateRoute(
		taskType: RoutingTaskType,
		config: { provider: AIProviderName; model: string }
	): void {
		this.routes[taskType] = config;
	}

	getProviderForTask(taskType: RoutingTaskType): AIProvider {
		const config = this.route(taskType);
		let providerName = config.provider;

		if (!this.isProviderAvailable(providerName)) {
			const fallback = PROVIDER_FALLBACK_ORDER.find((provider) =>
				this.isProviderAvailable(provider)
			);
			if (fallback) {
				providerName = fallback;
			}
		}

		return this.providers[providerName];
	}

	isProviderAvailable(name: AIProviderName): boolean {
		return Boolean(this.config.ai.providers[name]?.apiKey);
	}

	private fallbackCandidates(
		taskType: RoutingTaskType,
		requestedProvider?: AIProviderName,
		requestedModel?: string
	) {
		const routeProvider = this.route(taskType).provider;
		// A caller-selected provider is an explicit user choice. Do not silently
		// change cost, privacy, or model behavior underneath that choice. The same
		// applies to a caller-selected model: it is tied to the routed provider.
		if (requestedProvider !== undefined || requestedModel !== undefined) {
			return [requestedProvider || routeProvider];
		}

		const preferred = this.config.ai.defaultProvider || routeProvider;
		const available = PROVIDER_FALLBACK_ORDER.filter((provider) =>
			this.isProviderAvailable(provider)
		);

		// A task route is the primary product decision (for example, Claude for
		// deeper emotional reasoning). The configured default is a fallback policy,
		// not a reason to silently replace every task route. Keep the routed provider
		// in the list even when it has no key so provider mocks and local adapters can
		// still exercise the route when no configured provider is available.
		return [
			...new Set<AIProviderName>([
				routeProvider,
				preferred,
				...available,
				...PROVIDER_FALLBACK_ORDER
			])
		];
	}

	private modelFor(provider: AIProviderName, taskType: RoutingTaskType) {
		const route = this.route(taskType);
		if (provider === route.provider) return route.model;
		return this.config.ai.providers[provider]?.model || DEFAULT_PROVIDER_MODELS[provider];
	}

	private isRetryableProviderError(error: unknown, provider: AIProviderName, model: string) {
		const normalized = normalizeProviderError(error, provider, model);
		if (normalized.retryable) return true;
		// Preserve compatibility with provider adapters that have not yet adopted
		// AIProviderError while keeping explicit non-retryable categories strict.
		if (isAIProviderError(error)) return false;
		const providerError = error as {
			status?: number;
			message?: string;
			code?: string;
			cause?: { code?: string; message?: string };
		};
		const message = providerError?.message || '';
		const networkCode = providerError?.code || providerError?.cause?.code || '';
		return (
			providerError?.status === 429 ||
			(providerError?.status !== undefined && providerError.status >= 500) ||
			/\b(429|5\d\d)\b/.test(message) ||
			/network error|fetch failed|timeout|temporarily unavailable|service error|ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|UND_ERR_/i.test(
				`${message} ${networkCode}`
			)
		);
	}

	private isAbort(error: unknown, signal?: AbortSignal) {
		return Boolean(signal?.aborted || (error instanceof Error && error.name === 'AbortError'));
	}

	generateChat(
		taskType: RoutingTaskType,
		options: GenerateChatOptions & { stream: true }
	): Promise<AsyncGenerator<ChatStreamChunk, GenerateChatResult, unknown>>;
	generateChat(
		taskType: RoutingTaskType,
		options: GenerateChatOptions & { stream?: false }
	): Promise<GenerateChatResult>;
	generateChat(
		taskType: RoutingTaskType,
		options: GenerateChatOptions
	): Promise<GenerateChatResult | AsyncGenerator<ChatStreamChunk, GenerateChatResult, unknown>>;
	async generateChat(
		taskType: RoutingTaskType,
		options: GenerateChatOptions
	): Promise<GenerateChatResult | AsyncGenerator<ChatStreamChunk, GenerateChatResult, unknown>> {
		const executionContext: ExecutionContext =
			options.executionContext || DEFAULT_CHAT_EXECUTION_CONTEXT;
		if (options.enableWebSearch) {
			assertToolRequestAllowed(executionContext, { requiredCapabilities: ['browser'] });
		}
		const targetProvider = options.provider || this.route(taskType).provider;
		if (options.model !== undefined) validateModelIdentifier(targetProvider, options.model);
		const candidates = this.fallbackCandidates(taskType, options.provider, options.model);
		let lastError: unknown;

		for (const providerName of candidates) {
			if (
				!options.provider &&
				options.model === undefined &&
				!this.isProviderAvailable(providerName) &&
				candidates.some((candidate) => this.isProviderAvailable(candidate))
			) {
				continue;
			}
			const provider = this.providers[providerName];
			const mergedOptions = {
				...options,
				model: options.model ?? this.modelFor(providerName, taskType)
			};
			try {
				return await provider.generateChat(mergedOptions as GenerateChatOptions);
			} catch (error) {
				lastError = error;
				if (this.isAbort(error, options.signal)) throw error;
				if (
					!this.isRetryableProviderError(error, providerName, mergedOptions.model) ||
					providerName === candidates.at(-1)
				) {
					throw error;
				}
				logWarn('ai.provider_fallback', {
					provider: providerName,
					model: mergedOptions.model,
					operation: taskType
				});
			}
		}

		throw lastError instanceof Error ? lastError : new Error('No AI provider is available.');
	}
}

export const aiRouter = new AIRouter();

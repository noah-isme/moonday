import { getConfig, type MoondayConfig } from '../../config';
import type { AIProvider, GenerateChatOptions, GenerateChatResult } from '../types';
import {
	createProviderConfigError,
	createProviderError,
	fetchProvider,
	providerErrorFromResponse
} from '../errors';

export class DeepSeekProvider implements AIProvider {
	name = 'deepseek' as const;

	constructor(private readonly config: MoondayConfig = getConfig()) {}

	generateChat(
		options: GenerateChatOptions & { stream: true }
	): Promise<AsyncGenerator<string, GenerateChatResult, unknown>>;
	generateChat(options: GenerateChatOptions & { stream?: false }): Promise<GenerateChatResult>;
	generateChat(
		options: GenerateChatOptions
	): Promise<GenerateChatResult | AsyncGenerator<string, GenerateChatResult, unknown>>;
	async generateChat(
		options: GenerateChatOptions
	): Promise<GenerateChatResult | AsyncGenerator<string, GenerateChatResult, unknown>> {
		if (options.stream) {
			return this.generateChatStream(options);
		}
		return this.generateChatStandard(options);
	}

	private async generateChatStandard(options: GenerateChatOptions): Promise<GenerateChatResult> {
		const providerConfig = this.config.ai.providers.deepseek;
		const apiKey = providerConfig.apiKey;
		if (!apiKey) {
			throw createProviderConfigError('deepseek', 'DEEPSEEK_API_KEY');
		}

		const baseUrl = providerConfig.baseUrl;
		const model = options.model || providerConfig.model;

		const startTime = Date.now();
		const response = await fetchProvider('deepseek', model, `${baseUrl}/chat/completions`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${apiKey}`
			},
			signal: options.signal,
			body: JSON.stringify({
				model,
				messages: options.messages,
				temperature: options.temperature ?? 0.7,
				max_tokens: options.maxTokens ?? 2048
			})
		});

		if (!response.ok) {
			throw await providerErrorFromResponse('deepseek', model, response);
		}

		const data = (await response.json()) as {
			choices?: Array<{ message?: { content: string } }>;
			usage?: { prompt_tokens?: number; completion_tokens?: number };
		};
		const latencyMs = Date.now() - startTime;
		const content = data.choices?.[0]?.message?.content || '';

		return {
			content,
			provider: 'deepseek',
			model,
			inputTokens: data.usage?.prompt_tokens,
			outputTokens: data.usage?.completion_tokens,
			latencyMs
		};
	}

	private async generateChatStream(
		options: GenerateChatOptions
	): Promise<AsyncGenerator<string, GenerateChatResult, unknown>> {
		const providerConfig = this.config.ai.providers.deepseek;
		const apiKey = providerConfig.apiKey;
		if (!apiKey) {
			throw createProviderConfigError('deepseek', 'DEEPSEEK_API_KEY');
		}

		const baseUrl = providerConfig.baseUrl;
		const model = options.model || providerConfig.model;

		const startTime = Date.now();
		const response = await fetchProvider('deepseek', model, `${baseUrl}/chat/completions`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${apiKey}`
			},
			signal: options.signal,
			body: JSON.stringify({
				model,
				messages: options.messages,
				temperature: options.temperature ?? 0.7,
				max_tokens: options.maxTokens ?? 2048,
				stream: true,
				stream_options: {
					include_usage: true
				}
			})
		});

		if (!response.ok) {
			throw await providerErrorFromResponse('deepseek', model, response);
		}

		const reader = response.body?.getReader();
		if (!reader) {
			throw createProviderError({
				provider: 'deepseek',
				model,
				status: 503,
				category: 'provider_unavailable',
				message: 'DeepSeek returned a response without a readable stream.'
			});
		}

		async function* makeGenerator() {
			const decoder = new TextDecoder();
			let buffer = '';
			let fullContent = '';
			let promptTokens: number | undefined = undefined;
			let completionTokens: number | undefined = undefined;

			try {
				while (true) {
					const { done, value } = await reader!.read();
					if (done) break;

					buffer += decoder.decode(value, { stream: true });
					const lines = buffer.split(/\r?\n/);
					buffer = lines.pop() || '';

					for (const line of lines) {
						const trimmed = line.trim();
						if (!trimmed) continue;
						if (trimmed === 'data: [DONE]') continue;

						if (trimmed.startsWith('data: ')) {
							const jsonStr = trimmed.slice(6);
							try {
								const parsed = JSON.parse(jsonStr);
								const delta = parsed.choices?.[0]?.delta?.content || '';
								if (delta) {
									fullContent += delta;
									yield delta;
								}
								if (parsed.usage) {
									promptTokens = parsed.usage.prompt_tokens;
									completionTokens = parsed.usage.completion_tokens;
								}
							} catch {
								// Ignore malformed JSON chunks
							}
						}
					}
				}

				if (buffer) {
					const trimmed = buffer.trim();
					if (trimmed && trimmed !== 'data: [DONE]' && trimmed.startsWith('data: ')) {
						const jsonStr = trimmed.slice(6);
						try {
							const parsed = JSON.parse(jsonStr);
							const delta = parsed.choices?.[0]?.delta?.content || '';
							if (delta) {
								fullContent += delta;
								yield delta;
							}
							if (parsed.usage) {
								promptTokens = parsed.usage.prompt_tokens;
								completionTokens = parsed.usage.completion_tokens;
							}
						} catch {
							// Ignore
						}
					}
				}
			} finally {
				try {
					await reader!.cancel();
				} catch {
					// The provider may already have closed the stream.
				}
				reader!.releaseLock();
			}

			const latencyMs = Date.now() - startTime;

			return {
				content: fullContent,
				provider: 'deepseek' as const,
				model,
				inputTokens: promptTokens,
				outputTokens: completionTokens,
				latencyMs
			};
		}

		return makeGenerator();
	}
}

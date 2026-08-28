import {
	DEFAULT_PROVIDER_BASE_URLS,
	DEFAULT_PROVIDER_MODELS,
	getConfig,
	type MoondayConfig
} from '../../config';
import type {
	AIProvider,
	ChatMessage,
	ChatStreamChunk,
	GenerateChatOptions,
	GenerateChatResult
} from '../types';
import { DEFAULT_CHAT_EXECUTION_CONTEXT, assertToolRequestAllowed } from '../../capabilities';
import {
	createProviderConfigError,
	createProviderError,
	fetchProvider,
	providerErrorFromResponse
} from '../errors';

export const DEFAULT_KIWI_BASE_URL = DEFAULT_PROVIDER_BASE_URLS.kiwi;
export const DEFAULT_KIWI_MODEL = DEFAULT_PROVIDER_MODELS.kiwi;

type KiwiContentBlock =
	| { type: 'text'; text: string }
	| { type: 'image_url'; image_url: { url: string } }
	| { type: 'video_url'; video_url: { url: string; fps: number } };

type KiwiRequestMessage = Omit<ChatMessage, 'content' | 'images' | 'videos'> & {
	content: string | KiwiContentBlock[];
};

type KiwiResponse = {
	choices?: Array<{
		message?: { content?: string };
		delta?: { content?: string };
	}>;
	usage?: {
		prompt_tokens?: number;
		completion_tokens?: number;
	};
};

function requestMessages(messages: ChatMessage[]): KiwiRequestMessage[] {
	return messages.map(({ images, videos, ...message }) => {
		if (!images?.length && !videos?.length) return message;

		const content: KiwiContentBlock[] = [{ type: 'text', text: message.content }];
		for (const image of images || []) {
			content.push({
				type: 'image_url',
				image_url: { url: `data:${image.mediaType};base64,${image.data}` }
			});
		}
		for (const video of videos || []) {
			content.push({
				type: 'video_url',
				video_url: {
					url: `data:${video.mediaType};base64,${video.data}`,
					fps: 2
				}
			});
		}

		return { ...message, content };
	});
}

export class KiwiProvider implements AIProvider {
	name = 'kiwi' as const;

	constructor(private readonly config: MoondayConfig = getConfig()) {}

	generateChat(
		options: GenerateChatOptions & { stream: true }
	): Promise<AsyncGenerator<ChatStreamChunk, GenerateChatResult, unknown>>;
	generateChat(options: GenerateChatOptions & { stream?: false }): Promise<GenerateChatResult>;
	generateChat(
		options: GenerateChatOptions
	): Promise<GenerateChatResult | AsyncGenerator<ChatStreamChunk, GenerateChatResult, unknown>>;
	async generateChat(
		options: GenerateChatOptions
	): Promise<GenerateChatResult | AsyncGenerator<ChatStreamChunk, GenerateChatResult, unknown>> {
		if (options.enableWebSearch) {
			assertToolRequestAllowed(options.executionContext || DEFAULT_CHAT_EXECUTION_CONTEXT, {
				requiredCapabilities: ['browser']
			});
		}
		if (options.stream) return this.generateChatStream(options);
		return this.generateChatStandard(options);
	}

	private requestConfig(options: GenerateChatOptions, stream: boolean) {
		const providerConfig = this.config.ai.providers.kiwi;
		const key = providerConfig.apiKey;
		if (!key) throw createProviderConfigError('kiwi', 'KIWI_API_KEY');

		const baseUrl = providerConfig.baseUrl;
		const model = options.model || providerConfig.model;
		const body: Record<string, unknown> = {
			model,
			messages: requestMessages(options.messages),
			temperature: options.temperature ?? 0.7,
			max_tokens: options.maxTokens ?? 2048,
			stream
		};
		if (stream) body.stream_options = { include_usage: true };
		if (options.enableWebSearch) body.web_search = true;

		return { key, baseUrl, model, body };
	}

	private async fetchCompletion(options: GenerateChatOptions, stream: boolean) {
		const config = this.requestConfig(options, stream);
		const response = await fetchProvider(
			'kiwi',
			config.model,
			`${config.baseUrl}/chat/completions`,
			{
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${config.key}`
				},
				signal: options.signal,
				body: JSON.stringify(config.body)
			}
		);

		if (!response.ok) throw await providerErrorFromResponse('kiwi', config.model, response);
		return { response, model: config.model };
	}

	private async generateChatStandard(options: GenerateChatOptions): Promise<GenerateChatResult> {
		const startTime = Date.now();
		const { response, model } = await this.fetchCompletion(options, false);
		const data = (await response.json()) as KiwiResponse;

		return {
			content: data.choices?.[0]?.message?.content || '',
			provider: 'kiwi',
			model,
			inputTokens: data.usage?.prompt_tokens,
			outputTokens: data.usage?.completion_tokens,
			latencyMs: Date.now() - startTime
		};
	}

	private async generateChatStream(
		options: GenerateChatOptions
	): Promise<AsyncGenerator<ChatStreamChunk, GenerateChatResult, unknown>> {
		const startTime = Date.now();
		const { response, model } = await this.fetchCompletion(options, true);
		const reader = response.body?.getReader();
		if (!reader)
			throw createProviderError({
				provider: 'kiwi',
				model,
				status: 503,
				category: 'provider_unavailable',
				message: 'Kiwi returned a response without a readable stream.'
			});

		async function* streamResponse() {
			const decoder = new TextDecoder();
			let buffer = '';
			let content = '';
			let inputTokens: number | undefined;
			let outputTokens: number | undefined;

			try {
				while (true) {
					const { done, value } = await reader!.read();
					if (done) break;
					buffer += decoder.decode(value, { stream: true });
					const lines = buffer.split(/\r?\n/);
					buffer = lines.pop() || '';

					for (const line of lines) {
						const trimmed = line.trim();
						if (!trimmed.startsWith('data: ') || trimmed === 'data: [DONE]') continue;
						try {
							const chunk = JSON.parse(trimmed.slice(6)) as KiwiResponse;
							const token = chunk.choices?.[0]?.delta?.content || '';
							if (token) {
								content += token;
								yield token;
							}
							if (chunk.usage) {
								inputTokens = chunk.usage.prompt_tokens;
								outputTokens = chunk.usage.completion_tokens;
							}
						} catch {
							// Ignore incomplete or non-JSON stream events.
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

			return {
				content,
				provider: 'kiwi' as const,
				model,
				inputTokens,
				outputTokens,
				latencyMs: Date.now() - startTime
			};
		}

		return streamResponse();
	}
}

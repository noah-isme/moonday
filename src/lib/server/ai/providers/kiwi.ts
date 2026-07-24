import { env } from '$env/dynamic/private';
import type {
	AIProvider,
	ChatMessage,
	ChatStreamChunk,
	GenerateChatOptions,
	GenerateChatResult
} from '../types';

export const DEFAULT_KIWI_BASE_URL = 'https://api.kiwillm.in/v1';
export const DEFAULT_KIWI_MODEL = 'Qwen3.6-35B-A3B';

interface KiwiProviderError extends Error {
	status?: number;
}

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

function apiKey() {
	return (
		env.KIWI_API_KEY ||
		process.env.KIWI_API_KEY ||
		env.KIWILLM_API_KEY ||
		process.env.KIWILLM_API_KEY
	);
}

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

async function handleError(response: Response): Promise<never> {
	const responseText = await response.text();
	let message = `Kiwi LLM API error: ${response.status} ${response.statusText}`;

	try {
		const parsed = JSON.parse(responseText);
		if (parsed.error?.message) message = `Kiwi LLM API error: ${parsed.error.message}`;
	} catch {
		if (responseText) message += ` - ${responseText}`;
	}

	const error: KiwiProviderError = new Error(message);
	error.status = response.status;
	throw error;
}

export class KiwiProvider implements AIProvider {
	name = 'kiwi' as const;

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
		if (options.stream) return this.generateChatStream(options);
		return this.generateChatStandard(options);
	}

	private requestConfig(options: GenerateChatOptions, stream: boolean) {
		const key = apiKey();
		if (!key) throw new Error('KIWI_API_KEY is not set');

		const baseUrl = (env.KIWI_BASE_URL || DEFAULT_KIWI_BASE_URL).replace(/\/$/, '');
		const model = options.model || env.KIWI_MODEL || DEFAULT_KIWI_MODEL;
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
		let response: Response;

		try {
			response = await fetch(`${config.baseUrl}/chat/completions`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${config.key}`
				},
				body: JSON.stringify(config.body)
			});
		} catch (cause) {
			const error: KiwiProviderError = new Error(
				`Kiwi LLM network error: ${cause instanceof Error ? cause.message : String(cause)}`
			);
			error.status = 503;
			throw error;
		}

		if (!response.ok) await handleError(response);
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
		if (!reader) throw new Error('Kiwi LLM response body is not readable');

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

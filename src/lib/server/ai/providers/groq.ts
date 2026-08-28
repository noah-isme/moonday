import { getConfig, type MoondayConfig } from '../../config';
import type {
	AIProvider,
	GenerateChatOptions,
	GenerateChatResult,
	ChatStreamChunk
} from '../types';
import { searchToolsSpecification, executeTool } from '../../tools/browser';
import { DEFAULT_CHAT_EXECUTION_CONTEXT, assertToolRequestAllowed } from '../../capabilities';
import {
	createProviderConfigError,
	createProviderError,
	providerErrorFromResponse,
	providerNetworkError
} from '../errors';

interface GroqMessage {
	role: 'system' | 'user' | 'assistant' | 'tool';
	content?: string;
	name?: string;
	tool_call_id?: string;
	tool_calls?: Array<{
		id: string;
		type?: string;
		function: {
			name: string;
			arguments: string;
		};
	}>;
}

interface GroqChoice {
	message?: GroqMessage;
	delta?: {
		content?: string;
	};
	finish_reason?: string;
}

interface GroqResponse {
	choices?: GroqChoice[];
	usage?: {
		prompt_tokens?: number;
		completion_tokens?: number;
	};
}

async function handleResponseError(response: Response, model: string): Promise<never> {
	throw await providerErrorFromResponse('groq', model, response);
}

export class GroqProvider implements AIProvider {
	name = 'groq' as const;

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
		if (options.stream) {
			return this.generateChatStream(options);
		}
		return this.generateChatStandard(options);
	}

	private async generateChatStandard(options: GenerateChatOptions): Promise<GenerateChatResult> {
		const providerConfig = this.config.ai.providers.groq;
		const apiKey = providerConfig.apiKey;
		if (!apiKey) {
			throw createProviderConfigError('groq', 'GROQ_API_KEY');
		}

		const model = options.model || providerConfig.model;
		const baseUrl = providerConfig.baseUrl;
		const startTime = Date.now();
		const executionContext = options.executionContext || DEFAULT_CHAT_EXECUTION_CONTEXT;

		const requestMessages = [...options.messages];
		const currentTools = options.enableWebSearch ? searchToolsSpecification : undefined;

		let response: Response;
		try {
			const body: Record<string, unknown> = {
				model,
				messages: requestMessages.map((m) => ({
					role: m.role,
					content: m.content,
					name: m.name,
					tool_call_id: m.tool_call_id,
					tool_calls: m.tool_calls
				})),
				temperature: options.temperature ?? 0.7,
				max_tokens: options.maxTokens ?? 2048
			};
			if (currentTools) {
				body.tools = currentTools;
			}

			response = await fetch(`${baseUrl}/chat/completions`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${apiKey}`
				},
				signal: options.signal,
				body: JSON.stringify(body)
			});
		} catch (e: unknown) {
			if (options.signal?.aborted || (e instanceof Error && e.name === 'AbortError')) {
				throw e;
			}
			throw providerNetworkError('groq', model, e);
		}

		if (!response.ok) {
			await handleResponseError(response, model);
		}

		const data = (await response.json()) as GroqResponse;
		const choice = data.choices?.[0];
		const message = choice?.message;
		const finishReason = choice?.finish_reason;

		const promptTokens = data.usage?.prompt_tokens || 0;
		const completionTokens = data.usage?.completion_tokens || 0;

		if (finishReason === 'tool_calls' && message?.tool_calls && message.tool_calls.length > 0) {
			// Save the tool call message
			requestMessages.push({
				role: (message.role as 'system' | 'user' | 'assistant') || 'assistant',
				content: message.content || '',
				tool_calls: message.tool_calls
			});

			// Execute tool calls
			for (const toolCall of message.tool_calls) {
				const toolName = toolCall.function.name;
				assertToolRequestAllowed(executionContext, {
					requiredCapabilities:
						toolName === 'web_search' || toolName === 'deep_read' ? ['browser'] : []
				});
				let toolArgs: unknown;
				try {
					toolArgs = JSON.parse(toolCall.function.arguments);
				} catch {
					console.error('Failed to parse tool arguments; refusing the tool request.');
					throw new Error('Invalid tool arguments returned by the provider.');
				}

				// Execute tool
				const toolResult = await executeTool(toolName, toolArgs, executionContext);

				// Push tool response
				requestMessages.push({
					role: 'tool',
					tool_call_id: toolCall.id,
					name: toolName,
					content: toolResult
				});
			}

			// Do second request to Groq without tools to summarize
			let secondResponse: Response;
			try {
				secondResponse = await fetch(`${baseUrl}/chat/completions`, {
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						Authorization: `Bearer ${apiKey}`
					},
					signal: options.signal,
					body: JSON.stringify({
						model,
						messages: requestMessages.map((m) => ({
							role: m.role,
							content: m.content,
							name: m.name,
							tool_call_id: m.tool_call_id,
							tool_calls: m.tool_calls
						})),
						temperature: options.temperature ?? 0.7,
						max_tokens: options.maxTokens ?? 2048
					})
				});
			} catch (e: unknown) {
				if (options.signal?.aborted || (e instanceof Error && e.name === 'AbortError')) {
					throw e;
				}
				throw providerNetworkError('groq', model, e);
			}

			if (!secondResponse.ok) {
				await handleResponseError(secondResponse, model);
			}

			const secondData = (await secondResponse.json()) as GroqResponse;
			const latencyMs = Date.now() - startTime;
			const content = secondData.choices?.[0]?.message?.content || '';

			return {
				content,
				provider: 'groq',
				model,
				inputTokens: promptTokens + (secondData.usage?.prompt_tokens || 0),
				outputTokens: completionTokens + (secondData.usage?.completion_tokens || 0),
				latencyMs
			};
		}

		// No tool calls, standard return
		const latencyMs = Date.now() - startTime;
		const content = message?.content || '';

		return {
			content,
			provider: 'groq',
			model,
			inputTokens: promptTokens,
			outputTokens: completionTokens,
			latencyMs
		};
	}

	private async generateChatStream(
		options: GenerateChatOptions
	): Promise<AsyncGenerator<ChatStreamChunk, GenerateChatResult, unknown>> {
		const providerConfig = this.config.ai.providers.groq;
		const apiKey = providerConfig.apiKey;
		if (!apiKey) {
			throw createProviderConfigError('groq', 'GROQ_API_KEY');
		}

		const model = options.model || providerConfig.model;
		const baseUrl = providerConfig.baseUrl;
		const startTime = Date.now();
		const requestMessages = [...options.messages];
		const executionContext = options.executionContext || DEFAULT_CHAT_EXECUTION_CONTEXT;
		const currentTools = options.enableWebSearch ? searchToolsSpecification : undefined;

		// If web search is disabled, we do a direct stream call from the beginning
		if (!options.enableWebSearch) {
			let response: Response;
			try {
				response = await fetch(`${baseUrl}/chat/completions`, {
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						Authorization: `Bearer ${apiKey}`
					},
					signal: options.signal,
					body: JSON.stringify({
						model,
						messages: requestMessages.map((m) => ({
							role: m.role,
							content: m.content,
							name: m.name,
							tool_call_id: m.tool_call_id,
							tool_calls: m.tool_calls
						})),
						temperature: options.temperature ?? 0.7,
						max_tokens: options.maxTokens ?? 2048,
						stream: true,
						stream_options: {
							include_usage: true
						}
					})
				});
			} catch (e: unknown) {
				if (options.signal?.aborted || (e instanceof Error && e.name === 'AbortError')) {
					throw e;
				}
				throw providerNetworkError('groq', model, e);
			}

			if (!response.ok) {
				await handleResponseError(response, model);
			}

			const reader = response.body?.getReader();
			if (!reader) {
				throw createProviderError({
					provider: 'groq',
					model,
					status: 503,
					category: 'provider_unavailable',
					message: 'Groq returned a response without a readable stream.'
				});
			}

			async function* makeDirectGenerator() {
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
									const parsed = JSON.parse(jsonStr) as GroqResponse;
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
					}
					if (buffer) {
						const trimmed = buffer.trim();
						if (trimmed && trimmed !== 'data: [DONE]' && trimmed.startsWith('data: ')) {
							const jsonStr = trimmed.slice(6);
							try {
								const parsed = JSON.parse(jsonStr) as GroqResponse;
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
					provider: 'groq' as const,
					model,
					inputTokens: promptTokens,
					outputTokens: completionTokens,
					latencyMs
				};
			}

			return makeDirectGenerator();
		}

		// Otherwise, if enableWebSearch is true, execute the agentic loop (non-streaming first, then streaming second)
		let response: Response;
		try {
			response = await fetch(`${baseUrl}/chat/completions`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${apiKey}`
				},
				signal: options.signal,
				body: JSON.stringify({
					model,
					messages: requestMessages.map((m) => ({
						role: m.role,
						content: m.content,
						name: m.name,
						tool_call_id: m.tool_call_id,
						tool_calls: m.tool_calls
					})),
					temperature: options.temperature ?? 0.7,
					max_tokens: options.maxTokens ?? 2048,
					tools: currentTools
				})
			});
		} catch (e: unknown) {
			if (options.signal?.aborted || (e instanceof Error && e.name === 'AbortError')) {
				throw e;
			}
			throw providerNetworkError('groq', model, e);
		}

		if (!response.ok) {
			await handleResponseError(response, model);
		}

		// Check if it's a stream response (in case unit tests mock it)
		const contentType = response.headers.get('Content-Type');
		if (contentType?.includes('text/event-stream') || typeof response.json !== 'function') {
			const reader = response.body?.getReader();
			if (!reader) {
				throw createProviderError({
					provider: 'groq',
					model,
					status: 503,
					category: 'provider_unavailable',
					message: 'Groq returned a response without a readable stream.'
				});
			}

			async function* makeMockStreamGenerator() {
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
									const parsed = JSON.parse(jsonStr) as GroqResponse;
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
					provider: 'groq' as const,
					model,
					inputTokens: promptTokens,
					outputTokens: completionTokens,
					latencyMs
				};
			}

			return makeMockStreamGenerator();
		}

		const data = (await response.json()) as GroqResponse;
		const choice = data.choices?.[0];
		const message = choice?.message;
		const finishReason = choice?.finish_reason;

		let promptTokens = data.usage?.prompt_tokens || 0;
		let completionTokens = data.usage?.completion_tokens || 0;

		async function* makeGenerator() {
			if (finishReason === 'tool_calls' && message?.tool_calls && message.tool_calls.length > 0) {
				// Send status update event
				yield { type: 'status' as const, message: 'Cross-checking data on the web...' };

				// Save the tool call message
				requestMessages.push({
					role: (message.role as 'system' | 'user' | 'assistant') || 'assistant',
					content: message.content || '',
					tool_calls: message.tool_calls
				});

				// Execute tool calls
				for (const toolCall of message.tool_calls) {
					const toolName = toolCall.function.name;
					assertToolRequestAllowed(executionContext, {
						requiredCapabilities:
							toolName === 'web_search' || toolName === 'deep_read' ? ['browser'] : []
					});
					let toolArgs: unknown;
					try {
						toolArgs = JSON.parse(toolCall.function.arguments);
					} catch {
						console.error('Failed to parse tool arguments; refusing the tool request.');
						throw new Error('Invalid tool arguments returned by the provider.');
					}

					// Execute tool
					const toolResult = await executeTool(toolName, toolArgs, executionContext);

					// Push tool response
					requestMessages.push({
						role: 'tool',
						tool_call_id: toolCall.id,
						name: toolName,
						content: toolResult
					});
				}

				// Do second request (streaming the final result)
				let secondResponse: Response;
				try {
					secondResponse = await fetch(`${baseUrl}/chat/completions`, {
						method: 'POST',
						headers: {
							'Content-Type': 'application/json',
							Authorization: `Bearer ${apiKey}`
						},
						signal: options.signal,
						body: JSON.stringify({
							model,
							messages: requestMessages.map((m) => ({
								role: m.role,
								content: m.content,
								name: m.name,
								tool_call_id: m.tool_call_id,
								tool_calls: m.tool_calls
							})),
							temperature: options.temperature ?? 0.7,
							max_tokens: options.maxTokens ?? 2048,
							stream: true,
							stream_options: {
								include_usage: true
							}
						})
					});
				} catch (e: unknown) {
					if (options.signal?.aborted || (e instanceof Error && e.name === 'AbortError')) {
						throw e;
					}
					throw providerNetworkError('groq', model, e);
				}

				if (!secondResponse.ok) {
					await handleResponseError(secondResponse, model);
				}

				const reader = secondResponse.body?.getReader();
				if (!reader) {
					throw createProviderError({
						provider: 'groq',
						model,
						status: 503,
						category: 'provider_unavailable',
						message: 'Groq returned a response without a readable stream.'
					});
				}

				const decoder = new TextDecoder();
				let buffer = '';
				let fullContent = '';

				try {
					while (true) {
						const { done, value } = await reader.read();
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
									const parsed = JSON.parse(jsonStr) as GroqResponse;
									const delta = parsed.choices?.[0]?.delta?.content || '';
									if (delta) {
										fullContent += delta;
										yield { type: 'token' as const, content: delta };
									}
									if (parsed.usage) {
										promptTokens += parsed.usage.prompt_tokens || 0;
										completionTokens += parsed.usage.completion_tokens || 0;
									}
								} catch {
									// Ignore
								}
							}
						}
					}

					if (buffer) {
						const trimmed = buffer.trim();
						if (trimmed && trimmed !== 'data: [DONE]' && trimmed.startsWith('data: ')) {
							const jsonStr = trimmed.slice(6);
							try {
								const parsed = JSON.parse(jsonStr) as GroqResponse;
								const delta = parsed.choices?.[0]?.delta?.content || '';
								if (delta) {
									fullContent += delta;
									yield { type: 'token' as const, content: delta };
								}
								if (parsed.usage) {
									promptTokens += parsed.usage.prompt_tokens || 0;
									completionTokens += parsed.usage.completion_tokens || 0;
								}
							} catch {
								// Ignore
							}
						}
					}
				} finally {
					try {
						await reader.cancel();
					} catch {
						// The provider may already have closed the stream.
					}
					reader.releaseLock();
				}

				const latencyMs = Date.now() - startTime;
				return {
					content: fullContent,
					provider: 'groq' as const,
					model,
					inputTokens: promptTokens,
					outputTokens: completionTokens,
					latencyMs
				};
			} else {
				// No tool calls, output the content of the first response
				const content = message?.content || '';

				// Simulate streaming of the pre-fetched content
				if (content) {
					const words = content.split(' ');
					for (let i = 0; i < words.length; i++) {
						const wordChunk = words[i] + (i < words.length - 1 ? ' ' : '');
						yield { type: 'token' as const, content: wordChunk };
						await new Promise((r) => setTimeout(r, 10));
					}
				}

				const latencyMs = Date.now() - startTime;
				return {
					content,
					provider: 'groq' as const,
					model,
					inputTokens: promptTokens,
					outputTokens: completionTokens,
					latencyMs
				};
			}
		}

		return makeGenerator();
	}
}

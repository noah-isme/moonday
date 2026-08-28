import { redactSensitiveText } from '../security/redaction';
import type { AIProviderName } from './types';

export type ProviderErrorCategory =
	| 'not_configured'
	| 'authentication'
	| 'billing'
	| 'model_unavailable'
	| 'rate_limit'
	| 'timeout'
	| 'provider_unavailable'
	| 'invalid_request'
	| 'unknown';

export type ProviderErrorOptions = Readonly<{
	provider: AIProviderName;
	model?: string;
	status?: number;
	category?: ProviderErrorCategory;
	message?: string;
	detail?: string;
	cause?: unknown;
}>;

const PROVIDER_LABELS: Record<AIProviderName, string> = {
	deepseek: 'DeepSeek',
	claude: 'Claude',
	groq: 'Groq',
	kiwi: 'Kiwi'
};

function errorStatus(error: unknown): number | undefined {
	if (!error || typeof error !== 'object') return undefined;
	const status = (error as { status?: unknown }).status;
	return typeof status === 'number' && Number.isInteger(status) ? status : undefined;
}

function errorCode(error: unknown): string {
	if (!error || typeof error !== 'object') return '';
	const code = (error as { code?: unknown }).code;
	return typeof code === 'string' ? code : '';
}

function errorMessage(error: unknown): string {
	if (error instanceof Error) return error.message;
	if (typeof error === 'string') return error;
	return '';
}

function statusCategory(status: number | undefined): ProviderErrorCategory {
	if (status === 401 || status === 403) return 'authentication';
	if (status === 402) return 'billing';
	if (status === 404) return 'model_unavailable';
	if (status === 408 || status === 504) return 'timeout';
	if (status === 429) return 'rate_limit';
	if (status !== undefined && status >= 500) return 'provider_unavailable';
	if (status !== undefined && status >= 400) return 'invalid_request';
	return 'unknown';
}

function isNetworkFailure(error: unknown): boolean {
	const message = errorMessage(error);
	const code = errorCode(error);
	return /fetch failed|network|ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|UND_ERR_/i.test(
		`${message} ${code}`
	);
}

function defaultMessage(
	provider: AIProviderName,
	model: string | undefined,
	category: ProviderErrorCategory,
	status: number | undefined
): string {
	const label = PROVIDER_LABELS[provider];
	const modelHint = model ? ` for model "${redactSensitiveText(model)}"` : '';

	switch (category) {
		case 'not_configured':
			return `${label} API credentials are not configured.`;
		case 'authentication':
			return `${label} authentication failed. Check the configured API key and permissions.`;
		case 'billing':
			return `${label} rejected the request because of an account balance or billing issue.`;
		case 'model_unavailable':
			return `${label} could not find the requested model${modelHint}.`;
		case 'rate_limit':
			return `${label} rate limit reached. Try again later.`;
		case 'timeout':
			return `${label} request timed out. Try again.`;
		case 'provider_unavailable':
			return `${label} is temporarily unavailable${status ? ` (${status})` : ''}.`;
		case 'invalid_request':
			return `${label} rejected the request${status ? ` (${status})` : ''}. Check the model and request settings.`;
		default:
			return `${label} request failed${modelHint}.`;
	}
}

export class AIProviderError extends Error {
	readonly provider: AIProviderName;
	readonly model?: string;
	readonly status?: number;
	readonly category: ProviderErrorCategory;
	readonly retryable: boolean;
	/** Redacted provider detail retained for an explicit debug surface only. */
	readonly detail?: string;

	constructor(options: ProviderErrorOptions) {
		const category = options.category ?? statusCategory(options.status);
		super(
			options.message ?? defaultMessage(options.provider, options.model, category, options.status)
		);
		this.name = 'AIProviderError';
		this.provider = options.provider;
		this.model = options.model;
		this.status = options.status;
		this.category = category;
		this.retryable =
			category === 'rate_limit' || category === 'timeout' || category === 'provider_unavailable';
		this.detail = options.detail ? redactSensitiveText(options.detail).slice(0, 2_000) : undefined;
		if (options.cause !== undefined) this.cause = options.cause;
	}
}

export function isAIProviderError(error: unknown): error is AIProviderError {
	return error instanceof AIProviderError;
}

export function createProviderConfigError(
	provider: AIProviderName,
	credentialName: string
): AIProviderError {
	return new AIProviderError({
		provider,
		category: 'not_configured',
		message: `${credentialName} is not configured.`
	});
}

export function createProviderError(options: ProviderErrorOptions): AIProviderError {
	return new AIProviderError(options);
}

export function providerNetworkError(
	provider: AIProviderName,
	model: string | undefined,
	cause: unknown
): AIProviderError {
	return new AIProviderError({
		provider,
		model,
		status: 503,
		category: 'provider_unavailable',
		detail: errorMessage(cause),
		cause
	});
}

export async function providerErrorFromResponse(
	provider: AIProviderName,
	model: string | undefined,
	response: Response
): Promise<AIProviderError> {
	let detail = '';
	try {
		detail = await response.text();
	} catch {
		// The status code remains the reliable classification signal.
	}
	return new AIProviderError({
		provider,
		model,
		status: response.status,
		detail
	});
}

export function normalizeProviderError(
	error: unknown,
	provider: AIProviderName,
	model?: string
): AIProviderError {
	if (error instanceof AIProviderError) return error;

	const status = errorStatus(error);
	const message = errorMessage(error);
	const category =
		status !== undefined
			? statusCategory(status)
			: isNetworkFailure(error)
				? 'provider_unavailable'
				: 'unknown';
	return new AIProviderError({
		provider,
		model,
		status: status ?? (category === 'provider_unavailable' ? 503 : undefined),
		category,
		detail: message,
		cause: error
	});
}

/** Fetch wrapper used by providers so network failures have one typed shape. */
export async function fetchProvider(
	provider: AIProviderName,
	model: string | undefined,
	input: string | URL,
	init?: RequestInit
): Promise<Response> {
	try {
		return await globalThis.fetch(input, init);
	} catch (error) {
		if (init?.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
			throw error;
		}
		throw providerNetworkError(provider, model, error);
	}
}

export function providerLabel(provider: AIProviderName): string {
	return PROVIDER_LABELS[provider];
}

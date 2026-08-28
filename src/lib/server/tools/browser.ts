import {
	DEFAULT_CHAT_EXECUTION_CONTEXT,
	assertToolRequestAllowed,
	assertCapabilitiesAllowed,
	CapabilityRequestError,
	type ExecutionContext
} from '../capabilities';
import { getRuntimeEnvironment } from '../config/runtime';
import { logError, logWarn } from '../logging';

export interface SearchResult {
	title: string;
	url: string;
	snippet: string;
}

export interface SearXNGResult {
	title: string;
	url: string;
	content?: string;
	snippet?: string;
}

/**
 * Fetch search results from local self-hosted SearXNG with a strict 6-second timeout.
 */
export async function fetchFromSearXNG(query: string): Promise<SearchResult[]> {
	const baseUrl = getRuntimeEnvironment().SEARXNG_BASE_URL || 'http://localhost:8080';
	const url = `${baseUrl}/search?q=${encodeURIComponent(query)}&format=json&categories=general&language=id-ID`;

	const controller = new AbortController();
	const timeoutId = setTimeout(() => {
		controller.abort();
	}, 6000);

	try {
		const res = await fetch(url, {
			signal: controller.signal,
			headers: {
				Accept: 'application/json'
			}
		});

		if (!res.ok) {
			throw new Error(`SearXNG returned status ${res.status}: ${res.statusText}`);
		}

		const data = (await res.json()) as { results?: SearXNGResult[] };
		const results = data.results || [];

		// Ambil 3 hasil teratas (slice(0, 3)) dan mapping ke format standar
		return results.slice(0, 3).map((r) => ({
			title: r.title || 'Untitled',
			url: r.url || '',
			snippet: r.content || r.snippet || ''
		}));
	} finally {
		clearTimeout(timeoutId);
	}
}

/**
 * Fetch search results from Tavily Search API.
 */
export async function fetchFromTavily(query: string): Promise<SearchResult[]> {
	const tavilyKey = getRuntimeEnvironment().TAVILY_API_KEY;
	if (!tavilyKey) {
		throw new Error('TAVILY_API_KEY is not configured');
	}

	const res = await fetch('https://api.tavily.com/search', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			api_key: tavilyKey,
			query,
			search_depth: 'basic',
			max_results: 5
		})
	});

	if (!res.ok) {
		throw new Error(`Tavily search API responded with status ${res.status}: ${res.statusText}`);
	}

	const data = (await res.json()) as unknown;
	if (
		data &&
		typeof data === 'object' &&
		'results' in data &&
		Array.isArray((data as { results: unknown[] }).results)
	) {
		return (
			data as {
				results: Array<{ title?: string; url?: string; content?: string; snippet?: string }>;
			}
		).results.map((r) => ({
			title: r.title || 'Untitled',
			url: r.url || '',
			snippet: r.content || r.snippet || ''
		}));
	}
	return [];
}

/**
 * Fetch search results from Brave Search API.
 */
export async function fetchFromBrave(query: string): Promise<SearchResult[]> {
	const braveKey = getRuntimeEnvironment().BRAVE_SEARCH_API_KEY;
	if (!braveKey) {
		throw new Error('BRAVE_SEARCH_API_KEY is not configured');
	}

	const url = new URL('https://api.search.brave.com/res/v1/web/search');
	url.searchParams.set('q', query);
	url.searchParams.set('count', '5');

	const res = await fetch(url.toString(), {
		headers: {
			Accept: 'application/json',
			'X-Subscription-Token': braveKey
		}
	});

	if (!res.ok) {
		throw new Error(`Brave search API responded with status ${res.status}: ${res.statusText}`);
	}

	const data = (await res.json()) as unknown;
	if (
		data &&
		typeof data === 'object' &&
		'web' in data &&
		Array.isArray((data as { web: { results: unknown[] } }).web.results)
	) {
		return (
			data as {
				web: {
					results: Array<{ title?: string; url?: string; description?: string; snippet?: string }>;
				};
			}
		).web.results.map((r) => ({
			title: r.title || 'Untitled',
			url: r.url || '',
			snippet: r.description || r.snippet || ''
		}));
	}
	return [];
}

/**
 * Main webSearch dispatcher with fallback chain.
 */
export async function webSearch(
	query: string,
	executionContext: ExecutionContext = DEFAULT_CHAT_EXECUTION_CONTEXT
): Promise<SearchResult[]> {
	assertToolRequestAllowed(executionContext, { requiredCapabilities: ['browser'] });
	// Priority 1: SearXNG
	try {
		const results = await fetchFromSearXNG(query);
		if (results.length >= 1) {
			return results;
		}
	} catch {
		logWarn('web_search.provider_failed', { operation: 'searxng' });
	}

	// Priority 2: Tavily API
	const tavilyKey = getRuntimeEnvironment().TAVILY_API_KEY;
	if (tavilyKey) {
		try {
			const results = await fetchFromTavily(query);
			return results;
		} catch {
			logWarn('web_search.provider_failed', { operation: 'tavily' });
		}
	}

	// Priority 3: Brave API
	const braveKey = getRuntimeEnvironment().BRAVE_SEARCH_API_KEY;
	if (braveKey) {
		try {
			const results = await fetchFromBrave(query);
			return results;
		} catch {
			logWarn('web_search.provider_failed', { operation: 'brave' });
		}
	}

	// Fail-Safe
	logWarn('web_search.unavailable', { operation: 'provider_chain' });
	return [];
}

/**
 * Reads a web URL and returns its markdown contents via Jina Reader.
 * Truncates output to 6,000 characters.
 */
export async function deepRead(
	url: string,
	executionContext: ExecutionContext = DEFAULT_CHAT_EXECUTION_CONTEXT
): Promise<string> {
	assertToolRequestAllowed(executionContext, { requiredCapabilities: ['browser'] });
	try {
		// Zero-RAM Leak Law: Pure fetch to Jina AI Reader
		const jinaUrl = 'https://r.jina.ai/' + url;
		const res = await fetch(jinaUrl, {
			headers: {
				'X-Return-Format': 'markdown'
			}
		});

		if (!res.ok) {
			throw new Error(`Jina AI Reader responded with status ${res.status}: ${res.statusText}`);
		}

		const text = await res.text();

		// Truncate if exceeds 6,000 characters
		if (text.length > 6000) {
			return text.substring(0, 6000) + '\n\n[Content truncated to 6000 characters...]';
		}
		return text;
	} catch (error) {
		logError('web_search.deep_read_failed', undefined, { operation: 'deep_read' });
		throw error;
	}
}

/**
 * OpenAI Tool Specification for Groq
 */
export const searchToolsSpecification = [
	{
		type: 'function',
		function: {
			name: 'web_search',
			description:
				'Search the web for up-to-date information on a given query or topic. Returns top titles, URLs, and snippets.',
			parameters: {
				type: 'object',
				properties: {
					query: {
						type: 'string',
						description: 'The search query to look up on the web.'
					}
				},
				required: ['query']
			}
		}
	},
	{
		type: 'function',
		function: {
			name: 'deep_read',
			description:
				'Read the full webpage content from a specific URL, returned in clean markdown format.',
			parameters: {
				type: 'object',
				properties: {
					url: {
						type: 'string',
						description: 'The exact web URL to fetch and read.'
					}
				},
				required: ['url']
			}
		}
	}
];

const TOOL_CAPABILITY_REQUIREMENTS = {
	web_search: ['browser'],
	deep_read: ['browser']
} as const;

/**
 * Executes the requested tool and handles fallbacks gracefully.
 */
export async function executeTool(
	name: string,
	args: unknown,
	executionContext: ExecutionContext = DEFAULT_CHAT_EXECUTION_CONTEXT
): Promise<string> {
	// The general tool capability is checked before resolving the tool name so a
	// normal chat request gets the same deny-by-default result for every future
	// tool. Authorized callers still cannot invoke an unregistered tool by name.
	assertToolRequestAllowed(executionContext);
	const requiredCapabilities =
		TOOL_CAPABILITY_REQUIREMENTS[name as keyof typeof TOOL_CAPABILITY_REQUIREMENTS];
	if (!requiredCapabilities) throw new CapabilityRequestError();
	assertCapabilitiesAllowed(executionContext, requiredCapabilities);
	try {
		if (name === 'web_search') {
			if (args && typeof args === 'object' && 'query' in args && typeof args.query === 'string') {
				const query = args.query;
				if (!query) {
					throw new Error('Missing "query" parameter for web_search');
				}
				const results = await webSearch(query, executionContext);
				return JSON.stringify(results, null, 2);
			}
			throw new Error('Missing "query" parameter for web_search');
		} else if (name === 'deep_read') {
			if (args && typeof args === 'object' && 'url' in args && typeof args.url === 'string') {
				const url = args.url;
				if (!url) {
					throw new Error('Missing "url" parameter for deep_read');
				}
				const markdown = await deepRead(url, executionContext);
				return markdown;
			}
			throw new Error('Missing "url" parameter for deep_read');
		} else {
			throw new Error(`Unsupported tool: ${name}`);
		}
	} catch {
		logError('web_search.tool_failed', undefined, { operation: name });
		// Rule 2: Zero-leak fallback message back to LLM
		return '[System: Failed to access deep web content. Using general knowledge.]';
	}
}

import { env } from '$env/dynamic/private';
import type { ConfigSource } from './types';

/**
 * SvelteKit's one configuration adapter.
 *
 * The parser in `config/index.ts` is framework-neutral. This module is the
 * only shared-server boundary that knows how SvelteKit exposes runtime
 * environment values; the CLI's small Bun shim satisfies this import when it
 * runs outside SvelteKit.
 */
export function getRuntimeEnvironment(): ConfigSource {
	const processEnvironment = typeof process === 'undefined' ? {} : process.env;
	return { ...processEnvironment, ...env };
}

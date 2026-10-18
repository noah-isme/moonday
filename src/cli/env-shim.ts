/**
 * The shared Moonday core (`$lib/server/...`) reads configuration through
 * SvelteKit's `$env/*` virtual modules. Under plain Bun those modules do not
 * exist, so the terminal client maps them onto `process.env` — which is exactly
 * what `$env/dynamic/private` resolves to at runtime inside SvelteKit as well.
 *
 * This shim is loaded only by the CLI entrypoint, before any `$lib` module is
 * imported. Web, tests, and scripts keep their existing behavior.
 */

// Lets shared modules soften startup noise when running as the terminal client.
process.env.MOONDAY_CLI = '1';

// Minimal ambient typing for the Bun runtime plugin API — the project does not
// depend on bun-types, and this is the only Bun-specific surface the CLI uses.
interface BunPluginBuilder {
	module(
		specifier: string,
		factory: () => { exports: Record<string, unknown>; loader: 'object' }
	): void;
}

declare const Bun: {
	plugin(options: { name: string; setup: (build: BunPluginBuilder) => void }): void;
};

Bun.plugin({
	name: 'moonday-sveltekit-env-shim',
	setup(build) {
		const dynamicEnv = process.env as Record<string, string | undefined>;
		build.module('$env/dynamic/private', () => ({
			exports: { env: dynamicEnv },
			loader: 'object'
		}));
		build.module('$env/static/private', () => ({
			exports: dynamicEnv,
			loader: 'object'
		}));
		// `client.ts` reads `building` to skip opening PGlite during `vite build`.
		build.module('$app/environment', () => ({
			exports: { building: false, dev: false, browser: false, version: '' },
			loader: 'object'
		}));
	}
});

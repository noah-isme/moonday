import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// The private MVP has one explicit Node deployment target. The runtime
			// binds to loopback by default; hooks.server.ts enforces the same boundary.
			adapter: adapter(),

			// AppServices.svelte registers src/service-worker.ts itself, in production
			// builds only, so `vite dev` (and e2e) never runs a worker.
			serviceWorker: { register: false },

			typescript: {
				config: (config) => ({
					...config,
					include: [...config.include, '../drizzle.config.ts']
				})
			}
		})
	],
	server: {
		host: '127.0.0.1',
		port: 5180,
		strictPort: true
	},
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					fileParallelism: false,
					maxWorkers: 1,
					// Emits a single notice when Postgres is unreachable, so skipped
					// database suites are not mistaken for a clean run.
					globalSetup: ['./src/tests/helpers/global-setup.ts']
				}
			}
		]
	}
});

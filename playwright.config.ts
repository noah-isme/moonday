import { defineConfig, devices } from '@playwright/test';

const playwrightPort = process.env.PLAYWRIGHT_PORT || '5180';
const playwrightBaseUrl = `http://127.0.0.1:${playwrightPort}`;

/**
 * Playwright configuration for MOONDAY E2E and Visual Regression Testing.
 */
export default defineConfig({
	testDir: './e2e',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	workers: process.env.CI ? 1 : undefined,
	reporter: [['list'], ['html', { open: 'never' }]],
	use: {
		baseURL: playwrightBaseUrl,
		trace: 'on-first-retry',
		screenshot: 'only-on-failure',
		actionTimeout: 10000,
		// `reducedMotion` is only honoured inside `contextOptions`; a top-level
		// `use.reducedMotion` is silently ignored. Freezes the moon's rAF loop.
		contextOptions: { reducedMotion: 'reduce' }
	},
	expect: {
		toHaveScreenshot: {
			// The UI is full-dark and low-contrast, so the default per-pixel
			// threshold (0.2) hides even whole-page regressions. Keep both tight.
			threshold: 0.1,
			maxDiffPixelRatio: 0.01,
			animations: 'disabled'
		}
	},
	projects: [
		{
			name: 'chromium',
			use: { ...devices['Desktop Chrome'] }
		},
		{
			name: 'mobile-chrome',
			use: { ...devices['Pixel 5'] }
		}
	],
	webServer: {
		command: `bun run dev -- --host 127.0.0.1 --port ${playwrightPort}`,
		url: playwrightBaseUrl,
		// Local runs default to their own PGlite directory so e2e never touches .pglite/dev;
		// CI passes its Postgres URL through the environment. With reuseExistingServer, a dev
		// server already running on the port is reused with whatever database it opened.
		reuseExistingServer: !process.env.CI,
		env: { DATABASE_URL: process.env.DATABASE_URL ?? 'pglite:./.pglite/e2e' },
		timeout: 120000
	}
});

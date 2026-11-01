import type { Page } from '@playwright/test';

/**
 * Mirrors DEFAULT_SETTINGS in src/lib/settings/persistence.ts (the e2e runner
 * cannot resolve `$lib`), with the welcome tour already completed so no spec
 * accidentally renders or snapshots the onboarding dialog.
 */
export const E2E_DEFAULT_SETTINGS = {
	provider: 'groq',
	model: 'openai/gpt-oss-20b',
	responseLanguage: 'auto',
	voiceInputEnabled: true,
	voiceOutputEnabled: true,
	voiceRate: 1.15,
	voiceName: '',
	memoryExtractionEnabled: true,
	proactiveCheckInsEnabled: true,
	proactiveCheckInFrequency: 'daily',
	proactiveCheckInTime: 'morning',
	localEmergencyNumber: '',
	theme: 'dark',
	checkInRemindersEnabled: false,
	onboardingCompleted: true
} as const;

let seedCounter = 0;

/**
 * Plants `moonday_settings` before any page script runs. Each call writes the full
 * merged object, so a later call (e.g. `{ theme: 'light' }`) keeps the earlier
 * defaults instead of overwriting them with a partial object.
 *
 * Every seed runs once per tab: a reload keeps whatever the app itself persisted,
 * which lets specs check that a choice survives a reload.
 */
export async function seedSettings(page: Page, overrides: Record<string, unknown> = {}) {
	const settings = { ...E2E_DEFAULT_SETTINGS, ...overrides };
	const marker = `moonday_e2e_settings_seed_${seedCounter++}`;
	await page.addInitScript(
		({ settings, marker }) => {
			try {
				if (sessionStorage.getItem(marker)) return;
				localStorage.setItem('moonday_settings', JSON.stringify(settings));
				sessionStorage.setItem(marker, '1');
			} catch {
				// Storage is unavailable on about:blank; the real navigation re-runs this.
			}
		},
		{ settings, marker }
	);
}

/**
 * Answers `/api/settings` with `{ preferences }` so the settings store never
 * reaches the e2e database. `body` adds extra top-level fields for specs that
 * already mock a richer settings fixture.
 */
export async function mockSettingsApi(
	page: Page,
	preferences: Record<string, unknown> = {},
	body: Record<string, unknown> = {}
) {
	await page.route('**/api/settings**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ ...body, preferences })
		})
	);
}

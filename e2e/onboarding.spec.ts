import { expect, test, type Page } from '@playwright/test';
import { mockSettingsApi, seedSettings } from './helpers/settings-seed';

// No snapshots here: this spec checks behaviour of the welcome tour only.

async function storedOnboardingCompleted(page: Page) {
	return page.evaluate(() => {
		const raw = localStorage.getItem('moonday_settings');
		return raw ? JSON.parse(raw).onboardingCompleted : undefined;
	});
}

function tour(page: Page) {
	return page.getByRole('dialog');
}

test.describe('welcome tour', () => {
	test.beforeEach(async ({ page }) => {
		await page.route('**/api/daily-continuity', (route) =>
			route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
		);
	});

	test('walks the three steps once and stays closed after a reload', async ({ page }) => {
		await mockSettingsApi(page, {});
		await seedSettings(page, { onboardingCompleted: false });
		await page.goto('/');

		const dialog = tour(page);
		await expect(dialog).toBeVisible({ timeout: 15_000 });
		await expect(dialog).toHaveAccessibleName('MOONDAY is a personal emotional navigator');
		await expect(dialog.getByText('It is not therapy and it does not diagnose')).toBeVisible();

		await dialog.getByRole('button', { name: 'Next' }).click();
		await expect(dialog).toHaveAccessibleName('Memory works by suggestion');
		await expect(dialog.getByRole('link', { name: 'Open the Memories page' })).toBeVisible();

		await dialog.getByRole('button', { name: 'Next' }).click();
		await expect(dialog).toHaveAccessibleName('Set up');
		await expect(dialog.getByLabel('Local emergency number (optional)')).toBeVisible();
		await expect(dialog.getByRole('group', { name: 'Mood' })).toBeVisible();

		await dialog.getByRole('button', { name: 'Finish' }).click();
		await expect(dialog).toBeHidden();
		expect(await storedOnboardingCompleted(page)).toBe(true);

		await page.reload();
		await page.waitForLoadState('networkidle');
		await expect(page.locator('main')).toBeVisible();
		await expect(tour(page)).toHaveCount(0);

		// Settings can bring it back.
		await page.goto('/settings');
		await page.waitForLoadState('networkidle');
		const reopen = page.getByRole('button', { name: 'Show the welcome tour again' });
		if (!(await reopen.isVisible())) {
			await page.getByText('Your data', { exact: true }).click();
		}
		await reopen.click();
		await expect(tour(page)).toBeVisible();
		await expect(tour(page)).toHaveAccessibleName('MOONDAY is a personal emotional navigator');
	});

	test('focuses Next, traps focus, and Escape closes and persists', async ({ page }) => {
		await mockSettingsApi(page, {});
		await seedSettings(page, { onboardingCompleted: false });
		await page.goto('/');

		const dialog = tour(page);
		await expect(dialog).toBeVisible({ timeout: 15_000 });
		const nextButton = dialog.getByRole('button', { name: 'Next' });
		const skipButton = dialog.getByRole('button', { name: 'Skip for now' });
		await expect(nextButton).toBeFocused();

		// Step one has no focusable content, so Next is the first focusable element
		// in the dialog and "Skip for now" the last.
		await skipButton.focus();
		await page.keyboard.press('Tab');
		await expect(nextButton).toBeFocused();
		await page.keyboard.press('Shift+Tab');
		await expect(skipButton).toBeFocused();

		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		expect(await storedOnboardingCompleted(page)).toBe(true);
	});

	// The store waits for /api/settings before showing the tour (P7.4).
	test('stays hidden when the server says the tour was completed elsewhere', async ({ page }) => {
		await mockSettingsApi(page, { onboardingCompleted: true });
		await page.goto('/');
		await page.waitForLoadState('networkidle');
		await expect(page.locator('main')).toBeVisible();
		await expect(tour(page)).toHaveCount(0);
	});
});

import { expect, test, type Page } from '@playwright/test';
import { mockSettingsApi, seedSettings } from './helpers/settings-seed';

// Same conversation fixtures and API mocks as e2e/chat-layout.spec.ts, so /chat
// never creates a conversation and every route renders deterministically.
const conversation = {
	id: '11111111-1111-4111-8111-111111111111',
	title: 'A conversation with a title that can wrap naturally',
	activeCharacterId: 'friendly',
	characterTone: 'friendly',
	summary: 'We reflected on making room for one manageable next step.',
	memoryExtractionEnabled: true,
	createdAt: '2026-07-23T08:00:00.000Z',
	updatedAt: '2026-07-23T09:30:00.000Z'
};

const messages = [
	{
		id: '22222222-2222-4222-8222-222222222222',
		conversationId: conversation.id,
		role: 'user',
		content: 'I have too many open thoughts and want to find one small next step.',
		createdAt: '2026-07-23T09:29:00.000Z'
	},
	{
		id: '33333333-3333-4333-8333-333333333333',
		conversationId: conversation.id,
		role: 'assistant',
		content:
			'That sounds closer to overload than laziness. Let us choose the smallest thought that deserves your attention first.',
		emotionLabel: 'overwhelmed',
		moodScore: -3,
		createdAt: '2026-07-23T09:30:00.000Z'
	}
];

const routes = ['/', '/chat', '/journal', '/memories', '/settings'] as const;
const viewports = [
	{ width: 375, height: 667 },
	{ width: 1280, height: 800 }
] as const;

const RUNNING_MOON = '[data-moon-running="true"]';

test.beforeEach(async ({ page }) => {
	await seedSettings(page);
	await mockSettingsApi(page);
	await page.route('**/api/conversations**', async (route) => {
		if (route.request().method() !== 'GET') return route.continue();
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				conversations: [conversation],
				messages: { [conversation.id]: messages }
			})
		});
	});
	await page.route('**/api/daily-continuity', (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
	);
});

async function radialGradientIds(page: Page) {
	return page.locator('radialGradient').evaluateAll((nodes) => nodes.map((node) => node.id));
}

test.describe('one live moon per viewport', () => {
	// `reducedMotion` must go through `contextOptions`; a top-level option is ignored.
	test.use({ contextOptions: { reducedMotion: 'no-preference' } });

	for (const viewport of viewports) {
		for (const path of routes) {
			test(`${path} at ${viewport.width}px runs exactly one moon with unique gradient ids`, async ({
				page
			}) => {
				// Server HTML always says data-moon-running="false", so a page that never hydrates
				// also reads as zero running moons. Record page errors to tell the two apart.
				const pageErrors: string[] = [];
				page.on('pageerror', (error) => pageErrors.push(error.message));

				await page.setViewportSize(viewport);
				await page.goto(path);
				await page.waitForLoadState('networkidle');

				// Generous timeout: a cold Vite dev server can hydrate slowly under parallel workers.
				await expect(
					page.locator(RUNNING_MOON),
					`page errors: ${JSON.stringify(pageErrors)}`
				).toHaveCount(1, { timeout: 15_000 });

				const ids = await radialGradientIds(page);
				expect(ids.length).toBeGreaterThan(0);
				expect(ids.every((id) => id.length > 0)).toBe(true);
				expect(new Set(ids).size).toBe(ids.length);
			});
		}
	}
});

test.describe('reduced motion', () => {
	test.use({ contextOptions: { reducedMotion: 'reduce' } });

	test('no moon animates while the page still renders its moon', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/journal');
		await page.waitForLoadState('networkidle');

		// Guard: the emulation must actually apply, or the count below is meaningless.
		expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(
			true
		);
		await expect(page.locator('main')).toBeVisible();
		const liveMoon = page.locator('[data-moon-running]').filter({ visible: true });
		await expect(liveMoon.first()).toBeVisible();
		await expect(liveMoon.first().locator('svg path').first()).toBeAttached();
		await expect(page.locator(RUNNING_MOON)).toHaveCount(0);
	});
});

test.describe('breathe with me', () => {
	test.use({ contextOptions: { reducedMotion: 'no-preference' } });

	test('the overlay moon is the only running moon, and Escape hands back to the page moon', async ({
		page
	}) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/');
		await page.waitForLoadState('networkidle');
		await expect(page.locator(RUNNING_MOON)).toHaveCount(1, { timeout: 15_000 });

		await page.getByRole('button', { name: 'Breathe with me' }).click();
		const dialog = page.getByRole('dialog', { name: 'Breathe with me' });
		await expect(dialog).toBeVisible();
		await expect(page.locator(RUNNING_MOON)).toHaveCount(1);
		await expect(dialog.locator(RUNNING_MOON)).toHaveCount(1);
		await expect(dialog.getByText(/Breathe (in|out)…/)).toBeVisible();

		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(page.locator(RUNNING_MOON)).toHaveCount(1);
	});

	test('opens from the chat header', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/chat');
		await page.waitForLoadState('networkidle');

		await page.getByRole('button', { name: 'Breathe with me' }).click();
		const dialog = page.getByRole('dialog', { name: 'Breathe with me' });
		await expect(dialog).toBeVisible();
		await expect(dialog.locator(RUNNING_MOON)).toHaveCount(1, { timeout: 15_000 });
		await expect(page.locator(RUNNING_MOON)).toHaveCount(1);

		await dialog.getByRole('button', { name: 'Stop' }).click();
		await expect(dialog).toBeHidden();
	});
});

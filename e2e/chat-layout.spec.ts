import { expect, test } from '@playwright/test';
import { mockSettingsApi, seedSettings } from './helpers/settings-seed';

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

test('wide chat prioritizes the active conversation and keeps controls accessible', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/chat');

	const desktopHistory = page.locator('aside[aria-label="Conversation history"]').first();
	await expect(desktopHistory.getByText('Recent moments')).toBeVisible();
	const historyBox = await desktopHistory.boundingBox();
	const composerBox = await page.getByRole('textbox', { name: 'Share a thought…' }).boundingBox();
	expect(historyBox?.width).toBeGreaterThanOrEqual(270);
	expect(composerBox?.width).toBeGreaterThan(historyBox?.width || 0);

	await expect(page.getByRole('button', { name: 'Start voice dictation' })).toBeVisible();
	await expect(
		page.getByRole('button', { name: "Don't suggest memories from this message" })
	).toBeVisible();
	await expect(page.getByRole('button', { name: 'Enable web research' })).toBeVisible();
});

test('narrow desktop opens conversation history as a drawer', async ({ page }) => {
	await page.setViewportSize({ width: 1024, height: 800 });
	await page.goto('/chat');

	const drawer = page.locator('aside[aria-label="Conversation history"]').last();
	await expect(drawer.getByText('Recent moments')).toBeHidden();
	await page.getByRole('button', { name: 'Open conversation history', exact: true }).click();
	await expect(page.locator('#conversation-history-toggle')).toBeChecked();
	await expect(drawer.getByText('Recent moments')).toBeVisible();
	await page.getByRole('button', { name: 'Close conversation history' }).last().click();
	await expect(drawer.getByText('Recent moments')).toBeHidden();
});

test('mobile header collapses secondary actions into a More menu', async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 667 });
	await page.goto('/chat');

	const more = page.getByRole('button', { name: 'More chat actions' });
	await expect(more).toBeVisible();
	await expect(page.getByRole('button', { name: 'Summary' })).toBeHidden();
	const box = await more.boundingBox();
	expect(box?.width).toBeGreaterThanOrEqual(44);
	expect(box?.height).toBeGreaterThanOrEqual(44);

	const menu = page.getByRole('menu', { name: 'More chat actions' });
	// Retry the click until the page has hydrated and the handler is attached.
	await expect(async () => {
		if (!(await menu.isVisible())) await more.click();
		await expect(menu).toBeVisible({ timeout: 1000 });
	}).toPass();
	for (const name of ['Summary', /voice/, 'Breathe with me', 'Companion context']) {
		const item = menu.getByRole('menuitem', { name });
		await expect(item).toBeVisible();
		expect((await item.boundingBox())?.height).toBeGreaterThanOrEqual(44);
	}

	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - document.documentElement.clientWidth
	);
	expect(overflow).toBeLessThanOrEqual(0);
});

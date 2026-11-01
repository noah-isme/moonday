import { test, expect, type Page } from '@playwright/test';
import { mockSettingsApi, seedSettings } from './helpers/settings-seed';

const fixedMoodLogs = [
	{
		id: 'mood-1',
		moodLabel: 'calm',
		moodScore: 2,
		energyLevel: 3,
		stressLevel: 2,
		note: 'Had a quiet evening, finished some reading.',
		createdAt: '2026-07-24T10:00:00.000Z'
	},
	{
		id: 'mood-2',
		moodLabel: 'motivated',
		moodScore: 5,
		energyLevel: 5,
		stressLevel: 3,
		note: 'Started building the new project, feeling very productive.',
		createdAt: '2026-07-23T10:00:00.000Z'
	},
	{
		id: 'mood-3',
		moodLabel: 'tired',
		moodScore: -1,
		energyLevel: 1,
		stressLevel: 2,
		note: 'Woke up late, feeling a bit sluggish today.',
		createdAt: '2026-07-22T10:00:00.000Z'
	},
	{
		id: 'mood-4',
		moodLabel: 'anxious',
		moodScore: -3,
		energyLevel: 3,
		stressLevel: 4,
		note: 'A bit worried about the upcoming review. Slept poorly.',
		createdAt: '2026-07-21T10:00:00.000Z'
	}
];

const fixedConversations = [
	{
		id: 'conv-1',
		title: 'Reflections on building MOONDAY',
		activeCharacterId: 'friendly',
		characterTone: 'friendly',
		summary: 'Building a personal AI companion with animated UI and voice features.',
		memoryExtractionEnabled: true,
		lastEmotionLabel: 'motivated',
		lastMoodScore: 4,
		createdAt: '2026-07-23T08:00:00.000Z',
		updatedAt: '2026-07-23T09:30:00.000Z'
	}
];

const fixedMessages = {
	'conv-1': [
		{
			id: 'msg-1',
			conversationId: 'conv-1',
			role: 'user',
			content: 'I have too many open thoughts and want to find one small next step.',
			emotionLabel: 'hopeful',
			emotionConfidence: 0.8,
			createdAt: '2026-07-23T09:29:00.000Z'
		},
		{
			id: 'msg-2',
			conversationId: 'conv-1',
			role: 'assistant',
			content:
				'That sounds closer to overload than laziness. Let us choose the smallest thought that deserves your attention first.',
			emotionLabel: 'overwhelmed',
			moodScore: -3,
			createdAt: '2026-07-23T09:30:00.000Z'
		}
	]
};

const fixedMemories = [
	{
		id: 'mem-1',
		type: 'project_memory',
		title: 'Building MOONDAY AI companion',
		content:
			'User is building MOONDAY, a private daily AI companion with animated UI, voice features, and local database memory.',
		importance: 9,
		confidence: 0.95,
		createdAt: '2026-07-21T10:00:00.000Z'
	},
	{
		id: 'mem-2',
		type: 'preference',
		title: 'Prefers practical coding advice',
		content:
			'The user prefers concise, practical coding guidance rather than excessive boilerplate or theoretical explanations.',
		importance: 7,
		confidence: 0.9,
		createdAt: '2026-07-22T10:00:00.000Z'
	}
];

const fixedReflections = [
	{
		id: 'refl-1',
		date: '2026-07-24',
		moodSummary: 'Reflective state.',
		emotionalSummary: "Processed today's updates.",
		importantEvents: 'Conversations and mood checking.',
		suggestedFocus: 'Continue regular check-ins.'
	}
];

const fixedJournalTrends = [
	{
		date: '2026-07-24',
		moodScore: 2,
		label: 'calm',
		createdAt: '2026-07-24T10:00:00.000Z'
	},
	{
		date: '2026-07-23',
		moodScore: 5,
		label: 'motivated',
		createdAt: '2026-07-23T10:00:00.000Z'
	},
	{
		date: '2026-07-22',
		moodScore: -1,
		label: 'tired',
		createdAt: '2026-07-22T10:00:00.000Z'
	},
	{
		date: '2026-07-21',
		moodScore: -3,
		label: 'anxious',
		createdAt: '2026-07-21T10:00:00.000Z'
	}
];

const fixedWeekly = {
	reflection: {
		id: 'weekly-1',
		weekStart: '2026-07-20',
		summary: 'Your logged mood averaged 3.5 out of 5 across 4 check-ins this week.',
		whatHelped: 'You kept building MOONDAY in view.',
		whatFeltHeavy:
			'Your logged stress averaged 2.5 out of 5. Treat this as a signal to check in, not a diagnosis.',
		suggestedFocus: 'Choose one small, realistic thing that would make the next few days easier.',
		status: 'active',
		correction: null
	},
	draft: {
		summary: 'Your logged mood averaged 3.5 out of 5 across 4 check-ins this week.',
		insights: ['You kept building MOONDAY in view.'],
		suggestions: ['Choose one small, realistic thing that would make the next few days easier.']
	},
	emotionSummary: {
		weekStart: '2026-07-20',
		sampleSize: { moods: 4, messages: 3 },
		averageMood: 0.7,
		previousAverageMood: -0.3,
		delta: 1,
		dailyAverages: [
			{ date: '2026-07-20', average: 2 },
			{ date: '2026-07-21', average: 3 },
			{ date: '2026-07-22', average: -1 },
			{ date: '2026-07-23', average: 0 },
			{ date: '2026-07-24', average: null },
			{ date: '2026-07-25', average: null },
			{ date: '2026-07-26', average: null }
		],
		topEmotions: [
			{ label: 'calm', count: 3, share: 0.43 },
			{ label: 'tired', count: 2, share: 0.29 },
			{ label: 'hopeful', count: 1, share: 0.14 }
		],
		notableShifts: [{ date: '2026-07-22', from: 3, to: -1, change: -4 }],
		narrative:
			'Your check-ins leaned toward calm, tired and hopeful, with the overall tone somewhere around the middle. Compared with last week, things seemed a little lighter. A noticeable shift around Wednesday, when the day felt heavier than the one before. This is a pattern in what you logged, not a diagnosis.'
	},
	weekStart: '2026-07-20'
};

const fixedContinuity = {};

const fixedSettings = {
	profile: { name: 'User', bio: '', occupation: '', communicationStyle: {} },
	characterProfiles: [
		{
			id: 'friendly',
			name: 'Friendly MOONDAY',
			description: 'Warm, reflective, gently witty, practical, emotionally aware.',
			tone: 'friendly',
			humorLevel: 3,
			sarcasmLevel: 1,
			emotionalWarmth: 5,
			moralDirectness: 3
		},
		{
			id: 'calm',
			name: 'Calm MOONDAY',
			description: 'Gentle, steady, minimal words, deep listening.',
			tone: 'calm',
			humorLevel: 1,
			sarcasmLevel: 0,
			emotionalWarmth: 4,
			moralDirectness: 2
		}
	],
	activeCharacterId: 'friendly',
	provider: 'deepseek',
	model: 'deepseek-chat',
	responseLanguage: 'en',
	memoryExtractionEnabled: true,
	voiceEnabled: true,
	speechLanguage: 'id-ID'
};

/**
 * Navigate and wait until the page is visually stable.
 *
 * Fonts must be awaited on the page being screenshotted, not on an earlier one:
 * webfont metrics change layout, and the chat list auto-scrolls on mount, so a
 * late reflow leaves the scroll container a few pixels off its resting position.
 */
async function gotoStable(page: Page, path: string) {
	await page.goto(path);
	await page.waitForLoadState('networkidle');
	// document.fonts.ready resolves to a FontFaceSet, which is not serializable.
	await page.evaluate(() => document.fonts.ready.then(() => {}));
	await page.evaluate(async () => {
		const scrollTops = () =>
			[...document.querySelectorAll('*')]
				.filter((node) => node.scrollHeight > node.clientHeight + 4)
				.map((node) => node.scrollTop);

		let previous = scrollTops();
		let stableFrames = 0;
		// Bail out after ~2s so a perpetual animation cannot hang the run.
		for (let frame = 0; frame < 120 && stableFrames < 3; frame++) {
			await new Promise((resolve) => requestAnimationFrame(resolve));
			const current = scrollTops();
			const unchanged =
				current.length === previous.length && current.every((v, i) => v === previous[i]);
			stableFrames = unchanged ? stableFrames + 1 : 0;
			previous = current;
		}
	});
}

test.describe('MOONDAY Visual Regression Tests', () => {
	let pageErrors: Error[] = [];

	test.beforeEach(async ({ page }) => {
		pageErrors = [];
		page.on('pageerror', (error) => pageErrors.push(error));

		// Fix time for consistent screenshots
		await page.clock.setFixedTime(new Date('2026-07-24T10:00:00Z'));

		// Mood check-ins live in localStorage and have no GET endpoint, so the fixture
		// has to be planted in the browser. The store no longer seeds invented
		// check-ins of its own, which means test data now comes from the test.
		await page.addInitScript((logs) => {
			try {
				localStorage.setItem('moonday_mood_logs', JSON.stringify(logs));
			} catch {
				// Storage is unavailable on about:blank; the real navigation re-runs this.
			}
		}, fixedMoodLogs);

		// Seeds onboardingCompleted: true so no snapshot captures the welcome tour.
		await seedSettings(page);

		// Mock all API routes with fixed fixtures
		await page.route('**/api/mood**', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(fixedMoodLogs)
			})
		);

		await page.route('**/api/conversations**', async (route) => {
			if (route.request().method() !== 'GET') return route.continue();
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					conversations: fixedConversations,
					messages: fixedMessages
				})
			});
		});

		await page.route('**/api/memories**', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(fixedMemories)
			})
		);

		await page.route('**/api/reflections**', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(fixedReflections)
			})
		);

		await page.route('**/api/journal/trends', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(fixedJournalTrends)
			})
		);

		await page.route('**/api/journal/weekly', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(fixedWeekly)
			})
		);

		await page.route('**/api/daily-continuity', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(fixedContinuity)
			})
		);

		await mockSettingsApi(page, {}, fixedSettings);
	});

	test.afterEach(() => {
		expect(pageErrors).toEqual([]);
	});

	test('Home page matches visual snapshot', async ({ page }) => {
		await gotoStable(page, '/');
		await expect(page).toHaveScreenshot('home-page.png', { fullPage: true });
	});

	test('Chat page matches visual snapshot', async ({ page }) => {
		await gotoStable(page, '/chat');
		await expect(page).toHaveScreenshot('chat-page.png', { fullPage: true });
	});

	test('Journal page matches visual snapshot', async ({ page }) => {
		await gotoStable(page, '/journal');
		await expect(page).toHaveScreenshot('journal-page.png', { fullPage: true });
	});

	test('Memories page matches visual snapshot', async ({ page }) => {
		await gotoStable(page, '/memories');
		await expect(page).toHaveScreenshot('memories-page.png', { fullPage: true });
	});

	test('Settings page matches visual snapshot', async ({ page }) => {
		await gotoStable(page, '/settings');
		await expect(page).toHaveScreenshot('settings-page.png', { fullPage: true });
	});

	test.describe('light theme', () => {
		test.beforeEach(async ({ page }) => {
			// Merged into the same seed, so onboardingCompleted stays true.
			await seedSettings(page, { theme: 'light' });
		});

		test('Home page (light) matches visual snapshot', async ({ page }) => {
			await gotoStable(page, '/');
			await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
			await expect(page).toHaveScreenshot('home-page-light.png', { fullPage: true });
		});

		test('Settings page (light) matches visual snapshot', async ({ page }) => {
			await gotoStable(page, '/settings');
			await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
			await expect(page).toHaveScreenshot('settings-page-light.png', { fullPage: true });
		});
	});
});

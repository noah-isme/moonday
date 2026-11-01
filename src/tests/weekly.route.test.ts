import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';

vi.mock('$lib/server/ai/router', () => ({ aiRouter: { generateChat: vi.fn() } }));

import { databaseAvailable } from './helpers/database';
import { aiRouter } from '$lib/server/ai/router';
import { GET } from '../routes/api/journal/weekly/+server';
import { POST as postNarrative } from '../routes/api/journal/weekly/narrative/+server';
import { getUserMessageEmotionsInRange } from '../lib/server/db/queries/messages';
import { closeDatabase, db } from '../lib/server/db/client';
import { conversations, messages, moodLogs, users } from '../lib/server/db/schema';
import { matchesDiagnosticLanguage } from '$lib/safety/blocklist';

const generateChat = vi.mocked(aiRouter.generateChat);

let addressCounter = 0;
function createEvent(request: Request): RequestEvent {
	// A fresh client address per call keeps the 5/min narrative limit out of the way.
	const address = `10.0.0.${++addressCounter}`;
	return {
		request,
		params: {},
		route: { id: '/api/journal/weekly' },
		url: new URL(request.url),
		platform: undefined,
		locals: {},
		cookies: { get: () => undefined, set: () => {}, delete: () => {} },
		fetch: () => Promise.resolve(new Response()),
		getClientAddress: () => address
	} as unknown as RequestEvent;
}

type EmotionSummaryBody = {
	weekStart: string;
	sampleSize: { moods: number; messages: number };
	averageMood: number | null;
	dailyAverages: { date: string; average: number | null }[];
	topEmotions: { label: string; count: number; share: number }[];
	narrative: string;
};
type NarrativeBody = { weekStart: string; narrative: string; source: 'ai' | 'deterministic' };

async function getSummary() {
	const response = await GET(
		createEvent(new Request('http://localhost/api/journal/weekly')) as never
	);
	expect(response.status).toBe(200);
	const body = (await response.json()) as { weekStart: string; emotionSummary: EmotionSummaryBody };
	return body;
}

async function requestNarrative() {
	const response = await postNarrative(
		createEvent(
			new Request('http://localhost/api/journal/weekly/narrative', { method: 'POST' })
		) as never
	);
	expect(response.status).toBe(200);
	return (await response.json()) as NarrativeBody;
}

function chatResult(content: string) {
	return { content, provider: 'groq', model: 'test-model' } as Awaited<
		ReturnType<typeof aiRouter.generateChat>
	>;
}

describe.skipIf(!databaseAvailable)('weekly journal emotion summary routes', () => {
	let userId: string;
	let conversationId: string;
	const moodIds: string[] = [];
	let baseline: EmotionSummaryBody;

	beforeAll(async () => {
		// The routes resolve the single local user as the first row, so the test must use it too.
		let [user] = await db.select().from(users).limit(1);
		if (!user) {
			[user] = await db.insert(users).values({ displayName: 'Weekly route test user' }).returning();
		}
		userId = user.id;
		baseline = (await getSummary()).emotionSummary;

		const now = Date.now();
		const insertedMoods = await db
			.insert(moodLogs)
			.values([
				{ userId, moodLabel: 'calm', moodScore: 2, createdAt: new Date(now - 3000) },
				{ userId, moodLabel: 'calm', moodScore: 1, createdAt: new Date(now - 2000) },
				{ userId, moodLabel: 'tired', moodScore: -1, createdAt: new Date(now - 1000) }
			])
			.returning({ id: moodLogs.id });
		moodIds.push(...insertedMoods.map((row) => row.id));

		const [conversation] = await db
			.insert(conversations)
			.values({ userId, title: 'Weekly route test' })
			.returning();
		conversationId = conversation.id;
		await db.insert(messages).values([
			{
				conversationId,
				role: 'user',
				content: 'Weekly test one.',
				emotionLabel: 'hopeful',
				moodScore: 2,
				createdAt: new Date(now - 2500)
			},
			{
				conversationId,
				role: 'user',
				content: 'Weekly test two.',
				emotionLabel: 'anxious',
				moodScore: -2,
				createdAt: new Date(now - 1500)
			},
			// Excluded: assistant tone and unlabelled user messages.
			{
				conversationId,
				role: 'assistant',
				content: 'Weekly test reply.',
				emotionLabel: 'calm',
				moodScore: 3,
				createdAt: new Date(now - 1200)
			},
			{
				conversationId,
				role: 'user',
				content: 'Weekly test unlabelled.',
				createdAt: new Date(now - 1100)
			}
		]);
	});

	beforeEach(() => {
		generateChat.mockReset();
	});

	afterAll(async () => {
		if (conversationId) await db.delete(conversations).where(eq(conversations.id, conversationId));
		if (moodIds.length) await db.delete(moodLogs).where(inArray(moodLogs.id, moodIds));
		await closeDatabase();
	});

	it('returns only labelled user-message emotions for the given user and range', async () => {
		const start = new Date(Date.now() - 60_000);
		const end = new Date(Date.now() + 60_000);
		const rows = await getUserMessageEmotionsInRange(userId, start, end);
		const labels = rows.map((row) => row.emotionLabel);
		expect(labels).toEqual(expect.arrayContaining(['hopeful', 'anxious']));
		expect(rows.every((row) => row.emotionLabel !== null)).toBe(true);
		expect(rows).not.toContainEqual(
			expect.objectContaining({ emotionLabel: 'calm', moodScore: 3 })
		);
		expect(Object.keys(rows[0]).sort()).toEqual(['createdAt', 'emotionLabel', 'moodScore']);

		// Another user id sees none of these rows (a new user would change the "first user").
		expect(await getUserMessageEmotionsInRange(randomUUID(), start, end)).toEqual([]);
	});

	it('GET includes a deterministic emotionSummary built from the seeded rows', async () => {
		const body = await getSummary();
		const summary = body.emotionSummary;
		expect(summary.weekStart).toBe(body.weekStart);
		// Other suites may write to the shared local user concurrently, hence >=.
		expect(summary.sampleSize.moods).toBeGreaterThanOrEqual(baseline.sampleSize.moods + 3);
		expect(summary.sampleSize.messages).toBeGreaterThanOrEqual(baseline.sampleSize.messages + 2);
		expect(summary.averageMood).not.toBeNull();
		expect(summary.dailyAverages).toHaveLength(7);
		expect(summary.topEmotions.length).toBeGreaterThan(0);
		expect(summary.topEmotions.length).toBeLessThanOrEqual(3);
		expect(typeof summary.narrative).toBe('string');
		expect(matchesDiagnosticLanguage(summary.narrative)).toBeNull();
		expect(generateChat).not.toHaveBeenCalled();
	});

	it('narrative falls back to the deterministic text when the AI call throws', async () => {
		generateChat.mockRejectedValueOnce(new Error('No AI provider is available.'));
		const body = await requestNarrative();
		expect(body.source).toBe('deterministic');
		expect(body.narrative).toBe((await getSummary()).emotionSummary.narrative);
		expect(generateChat).toHaveBeenCalledWith(
			'reflection_deep',
			expect.objectContaining({ messages: expect.any(Array) })
		);
	});

	it('narrative returns the AI text with source "ai" when it is clean', async () => {
		const text = 'Your week seemed to lean toward calm, with a heavier moment near the end.';
		generateChat.mockResolvedValueOnce(chatResult(text));
		const body = await requestNarrative();
		expect(body).toMatchObject({ source: 'ai', narrative: text });
		// The prompt carries aggregates only, never message content.
		const [, options] = generateChat.mock.calls[0];
		expect(JSON.stringify(options)).not.toContain('Weekly test one.');
	});

	it('narrative falls back when the AI text makes a diagnostic claim', async () => {
		generateChat.mockResolvedValueOnce(
			chatResult('Looking at these numbers, you have depression and should seek help.')
		);
		const body = await requestNarrative();
		expect(body.source).toBe('deterministic');
		expect(body.narrative).not.toContain('you have depression');
	});

	it('narrative is rate-limited to five requests per minute per client', async () => {
		generateChat.mockResolvedValue(chatResult('A gentle week, it seems.'));
		const fixed = createEvent(
			new Request('http://localhost/api/journal/weekly/narrative', { method: 'POST' })
		);
		const statuses: number[] = [];
		for (let index = 0; index < 6; index++) {
			statuses.push((await postNarrative(fixed as never)).status);
		}
		expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
		expect(statuses[5]).toBe(429);
	});
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { databaseAvailable } from './helpers/database';
import { DELETE, GET, POST } from '../routes/api/feedback/+server';
import { GET as getConversations } from '../routes/api/conversations/+server';
import { closeDatabase, db } from '../lib/server/db/client';
import { conversations, messages, responseFeedback, users } from '../lib/server/db/schema';

function createEvent(request: Request): RequestEvent {
	return {
		request,
		params: {},
		route: { id: '/api/feedback' },
		url: new URL(request.url),
		platform: undefined,
		locals: {},
		cookies: { get: () => undefined, set: () => {}, delete: () => {} },
		fetch: () => Promise.resolve(new Response()),
		getClientAddress: () => '127.0.0.1'
	} as unknown as RequestEvent;
}

function feedbackRequest(method: 'POST' | 'DELETE', body: unknown) {
	return createEvent(
		new Request('http://localhost/api/feedback', {
			method,
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		})
	);
}

type TotalsBody = { totals: { feedbackType: string; count: number }[] };
type MessagePageBody = {
	messages: { id: string; role: string; feedbackType?: string | null }[];
};

describe.skipIf(!databaseAvailable)('response feedback routes', () => {
	let userId: string;
	let conversationId: string;
	let ratedMessageId: string;
	let unratedMessageId: string;
	let userMessageId: string;

	async function countFor(feedbackType: string) {
		const response = await GET(createEvent(new Request('http://localhost/api/feedback')) as never);
		expect(response.status).toBe(200);
		const body = (await response.json()) as TotalsBody;
		return body.totals.find((row) => row.feedbackType === feedbackType)?.count ?? 0;
	}

	beforeAll(async () => {
		// The route resolves the single local user as the first row, so the test must use it too.
		let [user] = await db.select().from(users).limit(1);
		if (!user) {
			[user] = await db
				.insert(users)
				.values({ displayName: 'Feedback route test user' })
				.returning();
		}
		userId = user.id;

		const [conversation] = await db
			.insert(conversations)
			.values({ userId, title: 'Feedback route test' })
			.returning();
		conversationId = conversation.id;

		const inserted = await db
			.insert(messages)
			.values([
				{
					conversationId,
					role: 'user',
					content: 'Feedback test question.',
					createdAt: new Date(Date.now() - 3000)
				},
				{
					conversationId,
					role: 'assistant',
					content: 'Feedback test answer.',
					provider: 'groq',
					model: 'test-model',
					createdAt: new Date(Date.now() - 2000)
				},
				{
					conversationId,
					role: 'assistant',
					content: 'Unrated follow-up.',
					createdAt: new Date(Date.now() - 1000)
				}
			])
			.returning();
		userMessageId = inserted[0].id;
		ratedMessageId = inserted[1].id;
		unratedMessageId = inserted[2].id;
	});

	afterAll(async () => {
		if (conversationId) await db.delete(conversations).where(eq(conversations.id, conversationId));
		await closeDatabase();
	});

	it('creates a rating, then changes it on a second POST', async () => {
		const helpfulBefore = await countFor('helpful');
		const tooLongBefore = await countFor('too_long');

		const created = await POST(
			feedbackRequest('POST', { messageId: ratedMessageId, feedbackType: 'helpful' }) as never
		);
		expect(created.status).toBe(200);
		const createdBody = await created.json();
		expect(createdBody.feedback).toMatchObject({
			messageId: ratedMessageId,
			feedbackType: 'helpful',
			provider: 'groq',
			model: 'test-model'
		});
		expect(await countFor('helpful')).toBe(helpfulBefore + 1);

		const changed = await POST(
			feedbackRequest('POST', { messageId: ratedMessageId, feedbackType: 'too_long' }) as never
		);
		expect(changed.status).toBe(200);
		expect((await changed.json()).feedback.id).toBe(createdBody.feedback.id);

		const rows = await db
			.select()
			.from(responseFeedback)
			.where(eq(responseFeedback.messageId, ratedMessageId));
		expect(rows).toHaveLength(1);
		expect(rows[0].feedbackType).toBe('too_long');
		expect(await countFor('helpful')).toBe(helpfulBefore);
		expect(await countFor('too_long')).toBe(tooLongBefore + 1);
	});

	it('rejects rating a user message', async () => {
		const response = await POST(
			feedbackRequest('POST', { messageId: userMessageId, feedbackType: 'helpful' }) as never
		);
		expect(response.status).toBe(404);
	});

	it('returns feedbackType on assistant rows of a conversation message page', async () => {
		const response = await getConversations(
			createEvent(
				new Request(`http://localhost/api/conversations?conversationId=${conversationId}`)
			) as never
		);
		expect(response.status).toBe(200);
		const body = (await response.json()) as MessagePageBody;
		const byId = new Map(body.messages.map((message) => [message.id, message]));
		expect(byId.get(ratedMessageId)?.feedbackType).toBe('too_long');
		expect(byId.get(unratedMessageId)?.feedbackType).toBeNull();
		expect(byId.get(userMessageId)?.feedbackType).toBeUndefined();
	});

	it('clears a rating with DELETE and reports 404 when nothing is left to clear', async () => {
		const tooLongBefore = await countFor('too_long');
		const cleared = await DELETE(feedbackRequest('DELETE', { messageId: ratedMessageId }) as never);
		expect(cleared.status).toBe(204);
		expect(await countFor('too_long')).toBe(tooLongBefore - 1);

		const rows = await db
			.select()
			.from(responseFeedback)
			.where(eq(responseFeedback.messageId, ratedMessageId));
		expect(rows).toHaveLength(0);

		const again = await DELETE(feedbackRequest('DELETE', { messageId: ratedMessageId }) as never);
		expect(again.status).toBe(404);
	});

	it('rejects a DELETE without a valid message id', async () => {
		const response = await DELETE(feedbackRequest('DELETE', { messageId: 'nope' }) as never);
		expect(response.status).toBe(400);
	});
});

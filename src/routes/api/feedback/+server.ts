import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { db } from '$lib/server/db';
import { users } from '$lib/server/db/schema';
import {
	deleteResponseFeedback,
	getFeedbackTotals,
	upsertResponseFeedback
} from '$lib/server/db/queries/feedback';
import { RESPONSE_FEEDBACK_TYPES } from '$lib/types/feedback';

async function getUser() {
	let [user] = await db.select().from(users).limit(1);
	if (!user) [user] = await db.insert(users).values({ displayName: 'Local User' }).returning();
	return user;
}

const feedbackSchema = z.object({
	messageId: z.string().uuid(),
	feedbackType: z.enum(RESPONSE_FEEDBACK_TYPES)
});

const clearFeedbackSchema = z.object({
	messageId: z.string().uuid()
});

export const POST: RequestHandler = async ({ request }) => {
	try {
		const { messageId, feedbackType } = feedbackSchema.parse(await request.json());
		const user = await getUser();
		const feedback = await upsertResponseFeedback({ userId: user.id, messageId, feedbackType });
		if (!feedback)
			return json(
				{ error: { code: 'NOT_FOUND', message: 'Response not found.' } },
				{ status: 404 }
			);
		return json({ feedback });
	} catch (error) {
		if (error instanceof z.ZodError)
			return json(
				{ error: { code: 'VALIDATION_ERROR', message: 'Choose a valid feedback option.' } },
				{ status: 400 }
			);
		return json(
			{ error: { code: 'DATABASE_ERROR', message: 'Unable to save feedback.' } },
			{ status: 500 }
		);
	}
};

export const DELETE: RequestHandler = async ({ request }) => {
	try {
		const { messageId } = clearFeedbackSchema.parse(await request.json());
		const user = await getUser();
		const deleted = await deleteResponseFeedback(user.id, messageId);
		if (!deleted)
			return json(
				{ error: { code: 'NOT_FOUND', message: 'No feedback to clear.' } },
				{ status: 404 }
			);
		return new Response(null, { status: 204 });
	} catch (error) {
		if (error instanceof z.ZodError || error instanceof SyntaxError)
			return json(
				{ error: { code: 'VALIDATION_ERROR', message: 'Choose a valid response.' } },
				{ status: 400 }
			);
		return json(
			{ error: { code: 'DATABASE_ERROR', message: 'Unable to clear feedback.' } },
			{ status: 500 }
		);
	}
};

export const GET: RequestHandler = async () => {
	try {
		const user = await getUser();
		const totals = await getFeedbackTotals(user.id);
		return json({
			totals,
			privacy:
				'Only category, provider, model, and response reference are stored. Response text is never copied into feedback.'
		});
	} catch {
		return json(
			{ error: { code: 'DATABASE_ERROR', message: 'Unable to load feedback totals.' } },
			{ status: 500 }
		);
	}
};

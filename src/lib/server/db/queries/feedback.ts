import { and, count, desc, eq, gte, inArray } from 'drizzle-orm';
import { db } from '../client';
import { conversations, messages, responseFeedback } from '../schema';
import type { ResponseFeedbackType } from '../../../types/feedback';

export interface UpsertResponseFeedbackInput {
	userId: string;
	messageId: string;
	feedbackType: ResponseFeedbackType;
}

/**
 * Save or change the rating for an assistant message the user owns.
 * Returns `null` when the message is not an assistant reply in one of the user's conversations.
 */
export async function upsertResponseFeedback({
	userId,
	messageId,
	feedbackType
}: UpsertResponseFeedbackInput) {
	const [message] = await db
		.select({ id: messages.id, provider: messages.provider, model: messages.model })
		.from(messages)
		.innerJoin(conversations, eq(messages.conversationId, conversations.id))
		.where(
			and(
				eq(messages.id, messageId),
				eq(messages.role, 'assistant'),
				eq(conversations.userId, userId)
			)
		)
		.limit(1);
	if (!message) return null;

	const [feedback] = await db
		.insert(responseFeedback)
		.values({
			userId,
			messageId,
			feedbackType,
			provider: message.provider,
			model: message.model
		})
		.onConflictDoUpdate({
			target: [responseFeedback.userId, responseFeedback.messageId],
			set: {
				feedbackType,
				provider: message.provider,
				model: message.model,
				updatedAt: new Date()
			}
		})
		.returning();
	return feedback;
}

/** Remove the user's rating for a message. Returns whether a rating existed. */
export async function deleteResponseFeedback(userId: string, messageId: string) {
	const deleted = await db
		.delete(responseFeedback)
		.where(and(eq(responseFeedback.userId, userId), eq(responseFeedback.messageId, messageId)))
		.returning({ id: responseFeedback.id });
	return deleted.length > 0;
}

/** Map of messageId → feedbackType for the given messages, limited to the user's own ratings. */
export async function getFeedbackForMessages(
	userId: string,
	messageIds: string[]
): Promise<Map<string, string>> {
	if (messageIds.length === 0) return new Map();
	const rows = await db
		.select({
			messageId: responseFeedback.messageId,
			feedbackType: responseFeedback.feedbackType
		})
		.from(responseFeedback)
		.where(
			and(eq(responseFeedback.userId, userId), inArray(responseFeedback.messageId, messageIds))
		);
	return new Map(rows.map((row) => [row.messageId, row.feedbackType]));
}

/** Rating counts per feedback type, most frequent first. */
export async function getFeedbackTotals(userId: string, since?: Date) {
	const conditions = [eq(responseFeedback.userId, userId)];
	if (since) conditions.push(gte(responseFeedback.updatedAt, since));
	return db
		.select({ feedbackType: responseFeedback.feedbackType, count: count(responseFeedback.id) })
		.from(responseFeedback)
		.where(and(...conditions))
		.groupBy(responseFeedback.feedbackType)
		.orderBy(desc(count(responseFeedback.id)));
}

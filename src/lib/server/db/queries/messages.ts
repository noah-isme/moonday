import { db } from '../client';
import { conversations, messages } from '../schema';
import { and, asc, eq, gte, isNotNull, lt } from 'drizzle-orm';

export interface CreateMessageInput {
	conversationId: string;
	role: string; // 'user' | 'assistant' | 'system'
	content: string;
	provider?: string;
	model?: string;
	emotionLabel?: string;
	moodScore?: number;
	emotionConfidence?: number | null;
}

export async function createMessage(input: CreateMessageInput) {
	const [result] = await db
		.insert(messages)
		.values({
			conversationId: input.conversationId,
			role: input.role,
			content: input.content,
			provider: input.provider,
			model: input.model,
			emotionLabel: input.emotionLabel,
			moodScore: input.moodScore,
			emotionConfidence: input.emotionConfidence
		})
		.returning();
	return result;
}

export async function getMessagesByConversationId(conversationId: string) {
	return db
		.select()
		.from(messages)
		.where(eq(messages.conversationId, conversationId))
		.orderBy(asc(messages.createdAt));
}

export async function updateMessageEmotion(
	id: string,
	emotionLabel: string,
	moodScore: number,
	emotionConfidence?: number | null
) {
	const [result] = await db
		.update(messages)
		.set({
			emotionLabel,
			moodScore,
			...(emotionConfidence !== undefined ? { emotionConfidence } : {})
		})
		.where(eq(messages.id, id))
		.returning();
	return result || null;
}

export async function deleteMessagesByConversationId(conversationId: string) {
	return db.delete(messages).where(eq(messages.conversationId, conversationId)).returning();
}

/**
 * Emotion tone of the user's own messages in `[start, end)`, oldest first.
 * Only labelled `role = 'user'` rows; message content is never selected.
 */
export async function getUserMessageEmotionsInRange(userId: string, start: Date, end: Date) {
	const rows = await db
		.select({
			createdAt: messages.createdAt,
			emotionLabel: messages.emotionLabel,
			moodScore: messages.moodScore
		})
		.from(messages)
		.innerJoin(conversations, eq(messages.conversationId, conversations.id))
		.where(
			and(
				eq(conversations.userId, userId),
				eq(messages.role, 'user'),
				isNotNull(messages.emotionLabel),
				gte(messages.createdAt, start),
				lt(messages.createdAt, end)
			)
		)
		.orderBy(asc(messages.createdAt));
	return rows.flatMap((row) =>
		row.emotionLabel === null ? [] : [{ ...row, emotionLabel: row.emotionLabel }]
	);
}

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { and, asc, desc, eq, lt, or } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { characterProfiles, conversations, messages, users } from '$lib/server/db/schema';
import { hydrateAssistantEmotions } from '$lib/server/conversations/emotion';
import { getFeedbackForMessages } from '$lib/server/db/queries/feedback';
import { z } from 'zod';
import { logError } from '$lib/server/logging';

const INITIAL_MESSAGE_LIMIT = 40;

async function getMessagePage(
	userId: string,
	conversationId: string,
	before?: Date,
	beforeId?: string,
	limit = INITIAL_MESSAGE_LIMIT
) {
	const conditions = [eq(messages.conversationId, conversationId)];
	if (before) {
		conditions.push(
			beforeId
				? or(
						lt(messages.createdAt, before),
						and(eq(messages.createdAt, before), lt(messages.id, beforeId))
					)!
				: lt(messages.createdAt, before)
		);
	}

	const rows = await db
		.select()
		.from(messages)
		.where(and(...conditions))
		.orderBy(desc(messages.createdAt), desc(messages.id))
		.limit(limit + 1);
	const hasMore = rows.length > limit;
	const page = rows.slice(0, limit).reverse();
	const feedback = await getFeedbackForMessages(
		userId,
		page.filter((row) => row.role === 'assistant').map((row) => row.id)
	);
	const hydrated = hydrateAssistantEmotions(page).map((row) =>
		row.role === 'assistant' ? { ...row, feedbackType: feedback.get(row.id) ?? null } : row
	);
	return { messages: hydrated, hasMore };
}

const messagePageSchema = z.object({
	conversationId: z.string().uuid(),
	before: z.coerce.date().optional(),
	beforeId: z.string().uuid().optional(),
	limit: z.coerce.number().int().min(10).max(100).default(INITIAL_MESSAGE_LIMIT)
});

export const GET: RequestHandler = async ({ url }) => {
	try {
		const [user] = await db.select().from(users).limit(1);
		if (!user) return json({ conversations: [], messages: {} });

		if (url.searchParams.has('conversationId')) {
			const input = messagePageSchema.parse(Object.fromEntries(url.searchParams));
			const [ownedConversation] = await db
				.select({ id: conversations.id })
				.from(conversations)
				.where(and(eq(conversations.id, input.conversationId), eq(conversations.userId, user.id)))
				.limit(1);
			if (!ownedConversation) {
				return json(
					{ error: { code: 'NOT_FOUND', message: 'Conversation not found.' } },
					{ status: 404 }
				);
			}

			return json(
				await getMessagePage(
					user.id,
					input.conversationId,
					input.before,
					input.beforeId,
					input.limit
				)
			);
		}

		const savedConversationRows = await db
			.select({ conversation: conversations, characterTone: characterProfiles.tone })
			.from(conversations)
			.leftJoin(characterProfiles, eq(conversations.activeCharacterId, characterProfiles.id))
			.where(eq(conversations.userId, user.id))
			.orderBy(desc(conversations.updatedAt));
		const savedConversations = savedConversationRows.map(({ conversation, characterTone }) => ({
			...conversation,
			characterTone: characterTone ?? undefined
		}));

		if (savedConversations.length === 0) {
			return json({ conversations: [], messages: {} });
		}

		const messagePages = await Promise.all(
			savedConversations.map(
				async (conversation) =>
					[conversation.id, await getMessagePage(user.id, conversation.id)] as const
			)
		);
		const messagesByConversation = Object.fromEntries(
			messagePages.map(([conversationId, page]) => [conversationId, page.messages])
		);
		const hasOlderMessages = Object.fromEntries(
			messagePages.map(([conversationId, page]) => [conversationId, page.hasMore])
		);

		return json({
			conversations: savedConversations,
			messages: messagesByConversation,
			hasOlderMessages
		});
	} catch (error) {
		if (error instanceof z.ZodError) {
			return json(
				{ error: { code: 'VALIDATION_ERROR', message: 'Invalid message page request.' } },
				{ status: 400 }
			);
		}
		logError('conversations.route_failed', error, {
			route: '/api/conversations',
			operation: 'list'
		});
		return json(
			{
				error: { code: 'CONVERSATIONS_UNAVAILABLE', message: 'Unable to load saved conversations.' }
			},
			{ status: 500 }
		);
	}
};

const createConversationSchema = z.object({
	characterId: z.string().trim().min(1).optional(),
	sourceConversationId: z.string().uuid().optional(),
	sourceMessageId: z.string().uuid().optional()
});

const isUuid = (value: string) =>
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** Create the welcome chat in PostgreSQL so the client never needs a local-only conversation. */
export const POST: RequestHandler = async ({ request }) => {
	try {
		const input = createConversationSchema.parse(await request.json().catch(() => ({})));
		let [user] = await db.select().from(users).limit(1);
		if (!user) {
			[user] = await db.insert(users).values({ displayName: 'Local User' }).returning();
		}
		if (input.sourceConversationId && input.sourceMessageId) {
			const [sourceConversation] = await db
				.select()
				.from(conversations)
				.where(eq(conversations.id, input.sourceConversationId))
				.limit(1);
			if (!sourceConversation || sourceConversation.userId !== user.id) {
				return json(
					{ error: { code: 'NOT_FOUND', message: 'Conversation not found.' } },
					{ status: 404 }
				);
			}
			const sourceMessages = await db
				.select()
				.from(messages)
				.where(eq(messages.conversationId, sourceConversation.id))
				.orderBy(asc(messages.createdAt));
			const branchAt = sourceMessages.findIndex((message) => message.id === input.sourceMessageId);
			if (branchAt === -1) {
				return json(
					{ error: { code: 'NOT_FOUND', message: 'Message not found.' } },
					{ status: 404 }
				);
			}
			const [conversation] = await db
				.insert(conversations)
				.values({
					userId: user.id,
					activeCharacterId: sourceConversation.activeCharacterId,
					memoryExtractionEnabled: sourceConversation.memoryExtractionEnabled,
					title: `Branch: ${sourceConversation.title || 'Reflection'}`
				})
				.returning();
			const copiedMessages = sourceMessages.slice(0, branchAt + 1);
			let branchMessages: typeof sourceMessages = [];
			if (copiedMessages.length > 0) {
				branchMessages = await db
					.insert(messages)
					.values(
						copiedMessages.map((message) => ({
							conversationId: conversation.id,
							role: message.role,
							content: message.content,
							provider: message.provider,
							model: message.model,
							emotionLabel: message.emotionLabel,
							moodScore: message.moodScore,
							emotionConfidence: message.emotionConfidence
						}))
					)
					.returning();
			}
			const hasMoreMessages = branchMessages.length > INITIAL_MESSAGE_LIMIT;
			return json(
				{
					conversation,
					messages: branchMessages.slice(-INITIAL_MESSAGE_LIMIT),
					hasMoreMessages
				},
				{ status: 201 }
			);
		}

		let character;
		if (input.characterId && isUuid(input.characterId)) {
			[character] = await db
				.select()
				.from(characterProfiles)
				.where(eq(characterProfiles.id, input.characterId))
				.limit(1);
		}
		if (!character) {
			[character] = await db
				.select()
				.from(characterProfiles)
				.where(eq(characterProfiles.tone, input.characterId || 'friendly'))
				.limit(1);
		}
		if (!character) {
			[character] = await db
				.select()
				.from(characterProfiles)
				.where(eq(characterProfiles.isDefault, true))
				.limit(1);
		}
		if (!character) {
			[character] = await db
				.insert(characterProfiles)
				.values({
					name: 'Friendly MOONDAY',
					description: 'Warm, reflective, gently witty, practical, and emotionally aware.',
					tone: 'friendly',
					traits: { warmth: 9, humor: 6, honesty: 8, sarcasm: 2, moralDirectness: 5 },
					temperature: 0.7,
					systemPrompt: 'Be warm, reflective, practical, and emotionally aware.',
					isDefault: true
				})
				.returning();
		}

		const [conversation] = await db
			.insert(conversations)
			.values({
				userId: user.id,
				activeCharacterId: character.id,
				title: `Reflections with ${character.name}`
			})
			.returning();
		const [welcomeMessage] = await db
			.insert(messages)
			.values({
				conversationId: conversation.id,
				role: 'assistant',
				content: `Hello! I'm here as ${character.name}. How are you feeling today? Let's navigate your thoughts together.`
			})
			.returning();

		return json(
			{
				conversation: { ...conversation, characterTone: character.tone ?? undefined },
				messages: [welcomeMessage]
			},
			{ status: 201 }
		);
	} catch (error) {
		logError('conversations.route_failed', error, {
			route: '/api/conversations',
			operation: 'create'
		});
		if (error instanceof z.ZodError) {
			return json(
				{ error: { code: 'VALIDATION_ERROR', message: 'Invalid conversation request.' } },
				{ status: 400 }
			);
		}
		return json(
			{
				error: {
					code: 'CONVERSATION_CREATE_FAILED',
					message: 'Unable to create a new conversation.'
				}
			},
			{ status: 500 }
		);
	}
};

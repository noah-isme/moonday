import { db } from '../client';
import {
	conversations,
	dailyReflections,
	memories,
	messages,
	moodLogs,
	userProfiles,
	users,
	weeklyReflections
} from '../schema';
import { decrypt } from '../encryption';
import { sanitizePreferences, type UserPreferences } from '../../../settings/preferences';
import { asc, eq, sql } from 'drizzle-orm';

/**
 * Read-only collector for the user's data export (`GET /api/export`).
 *
 * Security notes for reviewers:
 * - Every select below names its columns explicitly. That list is the export's
 *   allow-list: adding a column to the schema never adds it to the export.
 * - Only tables owned by the user are read, each filtered by `userId` (messages
 *   via the user's own conversation ids). `memory_embeddings`,
 *   `ai_provider_logs`, `response_feedback` and `character_profiles` are never
 *   read, and no `userId` column is emitted.
 * - Encrypted columns (`messages.content`, `memories.content`) are selected raw
 *   and decrypted per row, so one corrupt row (or a rotated key) yields a
 *   placeholder instead of failing the whole export. Drizzle's `encryptedText`
 *   would decrypt inside the driver mapping and throw for the whole query.
 * - All reads run in one read-only REPEATABLE READ transaction, so the export
 *   is a single consistent snapshot (no message without its conversation, no
 *   half-applied concurrent write).
 */

export const UNDECRYPTABLE_PLACEHOLDER = '[could not decrypt]';
export const EXPORT_SCHEMA_VERSION = 1;

export interface ExportMemory {
	id: string;
	type: string;
	title: string;
	content: string;
	importance: number;
	confidence: number;
	isSensitive: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface ExportMoodLog {
	id: string;
	moodLabel: string;
	moodScore: number;
	energyLevel: number | null;
	stressLevel: number | null;
	note: string | null;
	createdAt: string;
}

export interface ExportDailyReflection {
	id: string;
	date: string;
	moodSummary: string | null;
	emotionalSummary: string | null;
	importantEvents: string | null;
	suggestedFocus: string | null;
	createdAt: string;
	updatedAt: string;
}

export interface ExportWeeklyReflection {
	id: string;
	weekStart: string;
	summary: string;
	whatHelped: string;
	whatFeltHeavy: string;
	suggestedFocus: string;
	status: string;
	correction: string | null;
	createdAt: string;
	updatedAt: string;
}

export interface ExportMessage {
	id: string;
	role: string;
	content: string;
	provider: string | null;
	model: string | null;
	emotionLabel: string | null;
	moodScore: number | null;
	emotionConfidence: number | null;
	createdAt: string;
}

export interface ExportConversation {
	id: string;
	title: string | null;
	summary: string | null;
	activeCharacterId: string | null;
	lastEmotionLabel: string | null;
	createdAt: string;
	updatedAt: string;
	messages: ExportMessage[];
}

export interface UserExport {
	exportedAt: string;
	app: { name: 'MOONDAY'; schemaVersion: typeof EXPORT_SCHEMA_VERSION };
	profile: {
		name: string;
		bio: string | null;
		occupation: string | null;
		/** Synced preferences only (see `SYNCED_PREFERENCE_KEYS`). */
		preferences: UserPreferences;
	};
	memories: ExportMemory[];
	moodLogs: ExportMoodLog[];
	dailyReflections: ExportDailyReflection[];
	weeklyReflections: ExportWeeklyReflection[];
	conversations: ExportConversation[];
	undecryptableRows: number;
}

/**
 * Decrypts one raw column value. `decrypt` passes legacy plaintext through
 * unchanged and throws only for a well-formed value it cannot authenticate
 * (wrong key or tampered data). The error is deliberately not logged: it
 * carries no useful detail and the row content must stay out of logs.
 */
function decryptRow(raw: string, counter: { failed: number }): string {
	try {
		return decrypt(raw);
	} catch {
		counter.failed += 1;
		return UNDECRYPTABLE_PLACEHOLDER;
	}
}

const iso = (value: Date) => value.toISOString();

/** Thrown when a fetched message has no emitted conversation (never silently dropped). */
export class ExportIntegrityError extends Error {
	constructor() {
		super('Export integrity check failed: message without an emitted conversation.');
		this.name = 'ExportIntegrityError';
	}
}

export async function collectUserExport(userId: string, now = new Date()): Promise<UserExport> {
	return db.transaction((tx) => collectInSnapshot(tx, userId, now), {
		isolationLevel: 'repeatable read',
		accessMode: 'read only'
	});
}

type ExportTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function collectInSnapshot(tx: ExportTx, userId: string, now: Date): Promise<UserExport> {
	const counter = { failed: 0 };

	const [userRow] = await tx
		.select({ displayName: users.displayName })
		.from(users)
		.where(eq(users.id, userId))
		.limit(1);
	const [profileRow] = await tx
		.select({
			name: userProfiles.name,
			bio: userProfiles.bio,
			occupation: userProfiles.occupation,
			preferences: userProfiles.preferences
		})
		.from(userProfiles)
		.where(eq(userProfiles.id, userId))
		.limit(1);

	const memoryRows = await tx
		.select({
			id: memories.id,
			type: memories.type,
			title: memories.title,
			// Raw ciphertext: bypasses encryptedText's driver mapping (see header).
			rawContent: sql<string>`${memories.content}`,
			importance: memories.importance,
			confidence: memories.confidence,
			isSensitive: memories.isSensitive,
			createdAt: memories.createdAt,
			updatedAt: memories.updatedAt
		})
		.from(memories)
		.where(eq(memories.userId, userId))
		.orderBy(asc(memories.createdAt), asc(memories.id));

	// Full history: the existing list helpers cap mood logs (50) and daily
	// reflections (30), which would silently truncate an export.
	const moodRows = await tx
		.select({
			id: moodLogs.id,
			moodLabel: moodLogs.moodLabel,
			moodScore: moodLogs.moodScore,
			energyLevel: moodLogs.energyLevel,
			stressLevel: moodLogs.stressLevel,
			note: moodLogs.note,
			createdAt: moodLogs.createdAt
		})
		.from(moodLogs)
		.where(eq(moodLogs.userId, userId))
		.orderBy(asc(moodLogs.createdAt), asc(moodLogs.id));

	const dailyRows = await tx
		.select({
			id: dailyReflections.id,
			date: dailyReflections.date,
			moodSummary: dailyReflections.moodSummary,
			emotionalSummary: dailyReflections.emotionalSummary,
			importantEvents: dailyReflections.importantEvents,
			suggestedFocus: dailyReflections.suggestedFocus,
			createdAt: dailyReflections.createdAt,
			updatedAt: dailyReflections.updatedAt
		})
		.from(dailyReflections)
		.where(eq(dailyReflections.userId, userId))
		.orderBy(asc(dailyReflections.date), asc(dailyReflections.id));

	const weeklyRows = await tx
		.select({
			id: weeklyReflections.id,
			weekStart: weeklyReflections.weekStart,
			summary: weeklyReflections.summary,
			whatHelped: weeklyReflections.whatHelped,
			whatFeltHeavy: weeklyReflections.whatFeltHeavy,
			suggestedFocus: weeklyReflections.suggestedFocus,
			status: weeklyReflections.status,
			correction: weeklyReflections.correction,
			createdAt: weeklyReflections.createdAt,
			updatedAt: weeklyReflections.updatedAt
		})
		.from(weeklyReflections)
		.where(eq(weeklyReflections.userId, userId))
		.orderBy(asc(weeklyReflections.weekStart), asc(weeklyReflections.id));

	const conversationRows = await tx
		.select({
			id: conversations.id,
			title: conversations.title,
			summary: conversations.summary,
			activeCharacterId: conversations.activeCharacterId,
			lastEmotionLabel: conversations.lastEmotionLabel,
			createdAt: conversations.createdAt,
			updatedAt: conversations.updatedAt
		})
		.from(conversations)
		.where(eq(conversations.userId, userId))
		.orderBy(asc(conversations.createdAt), asc(conversations.id));

	// Joined on the owning conversation so only this user's messages are read
	// (and no id list is bound as parameters).
	const messageRows = await tx
		.select({
			id: messages.id,
			conversationId: messages.conversationId,
			role: messages.role,
			rawContent: sql<string>`${messages.content}`,
			provider: messages.provider,
			model: messages.model,
			emotionLabel: messages.emotionLabel,
			moodScore: messages.moodScore,
			emotionConfidence: messages.emotionConfidence,
			createdAt: messages.createdAt
		})
		.from(messages)
		.innerJoin(conversations, eq(messages.conversationId, conversations.id))
		.where(eq(conversations.userId, userId))
		.orderBy(asc(messages.createdAt), asc(messages.id));

	const messagesByConversation = new Map<string, ExportMessage[]>();
	for (const row of messageRows) {
		const list = messagesByConversation.get(row.conversationId) ?? [];
		list.push({
			id: row.id,
			role: row.role,
			content: decryptRow(row.rawContent, counter),
			provider: row.provider,
			model: row.model,
			emotionLabel: row.emotionLabel,
			moodScore: row.moodScore,
			emotionConfidence: row.emotionConfidence,
			createdAt: iso(row.createdAt)
		});
		messagesByConversation.set(row.conversationId, list);
	}

	const emittedConversationIds = new Set(conversationRows.map((row) => row.id));
	for (const conversationId of messagesByConversation.keys()) {
		if (!emittedConversationIds.has(conversationId)) throw new ExportIntegrityError();
	}

	return {
		exportedAt: iso(now),
		app: { name: 'MOONDAY', schemaVersion: EXPORT_SCHEMA_VERSION },
		profile: {
			name: profileRow?.name ?? userRow?.displayName ?? '',
			bio: profileRow?.bio ?? null,
			occupation: profileRow?.occupation ?? null,
			preferences: sanitizePreferences(profileRow?.preferences ?? {})
		},
		memories: memoryRows.map((row) => ({
			id: row.id,
			type: row.type,
			title: row.title,
			content: decryptRow(row.rawContent, counter),
			importance: row.importance,
			confidence: row.confidence,
			isSensitive: row.isSensitive,
			createdAt: iso(row.createdAt),
			updatedAt: iso(row.updatedAt)
		})),
		moodLogs: moodRows.map((row) => ({ ...row, createdAt: iso(row.createdAt) })),
		dailyReflections: dailyRows.map((row) => ({
			...row,
			createdAt: iso(row.createdAt),
			updatedAt: iso(row.updatedAt)
		})),
		weeklyReflections: weeklyRows.map((row) => ({
			id: row.id,
			weekStart: row.weekStart,
			summary: row.summary,
			whatHelped: row.whatHelped,
			whatFeltHeavy: row.whatFeltHeavy,
			suggestedFocus: row.suggestedFocus,
			status: row.status,
			correction: row.correction,
			createdAt: iso(row.createdAt),
			updatedAt: iso(row.updatedAt)
		})),
		conversations: conversationRows.map((row) => ({
			...row,
			createdAt: iso(row.createdAt),
			updatedAt: iso(row.updatedAt),
			messages: messagesByConversation.get(row.id) ?? []
		})),
		undecryptableRows: counter.failed
	};
}

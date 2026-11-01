import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import { databaseAvailable } from './helpers/database';
import { GET } from '../routes/api/export/+server';
import { closeDatabase, db } from '../lib/server/db/client';
import {
	conversations,
	dailyReflections,
	memories,
	messages,
	moodLogs,
	userProfiles,
	users,
	weeklyReflections
} from '../lib/server/db/schema';
import { createMessage } from '../lib/server/db/queries/messages';
import { updatePreferences } from '../lib/server/db/queries/profiles';
import { collectUserExport, UNDECRYPTABLE_PLACEHOLDER } from '../lib/server/db/queries/export';
import { setTestKeyOverride } from '../lib/server/db/encryption';
import { getRuntimeEnvironment } from '../lib/server/config/runtime';

/**
 * Data export (WP9). DB-gated: `beforeAll` clears `users` (cascade) in the
 * test database and seeds exactly one user. Run under the shared DB lock.
 */

// 32 bytes, used as the encryption key for this suite; must never leak.
const SENTINEL_KEY = 'SENTINELkey-export-0123456789abc';
const SENTINEL_SECRETS: Record<string, string> = {
	GROQ_API_KEY: 'sentinel-groq-key-7f3a',
	ANTHROPIC_API_KEY: 'sentinel-anthropic-key-7f3a',
	DEEPSEEK_API_KEY: 'sentinel-deepseek-key-7f3a',
	KIWI_API_KEY: 'sentinel-kiwi-key-7f3a',
	TAVILY_API_KEY: 'sentinel-tavily-key-7f3a',
	BRAVE_SEARCH_API_KEY: 'sentinel-brave-key-7f3a'
};

const USER_TEXT = 'I slept badly but the walk helped.';
const ASSISTANT_TEXT = 'I am glad the walk helped. What made it feel good?';
const MEMORY_TEXT = 'Evening walks calm Noah down.';

function exportEvent(query = '', headers: Record<string, string> = {}) {
	const request = new Request(`http://localhost/api/export${query}`, { headers });
	return { request, url: new URL(request.url) } as unknown as RequestEvent<
		Record<string, never>,
		'/api/export'
	>;
}

describe.skipIf(!databaseAvailable)('GET /api/export', () => {
	let userId: string;
	let conversationId: string;

	beforeAll(async () => {
		setTestKeyOverride(SENTINEL_KEY);
		for (const [name, value] of Object.entries(SENTINEL_SECRETS)) vi.stubEnv(name, value);

		await db.delete(users); // cascades to every user-owned table
		const [user] = await db.insert(users).values({ displayName: 'Export user' }).returning();
		userId = user.id;
		await db
			.insert(userProfiles)
			.values({ id: userId, name: 'Noah', bio: 'Night owl', occupation: 'Designer' });
		await db.insert(memories).values({
			userId,
			type: 'emotional_pattern',
			title: 'Walks help',
			content: MEMORY_TEXT,
			importance: 6,
			confidence: 0.8
		});
		await db
			.insert(moodLogs)
			.values({ userId, moodLabel: 'tired', moodScore: -1, note: 'Slow day' });
		await db.insert(dailyReflections).values({
			userId,
			date: '2026-10-03',
			moodSummary: 'Tired but okay',
			suggestedFocus: 'Sleep early'
		});
		await db.insert(weeklyReflections).values({
			userId,
			weekStart: '2026-09-28',
			summary: 'A slower week',
			whatHelped: 'Walks',
			whatFeltHeavy: 'Poor sleep',
			suggestedFocus: 'Rest'
		});
		const [conversation] = await db
			.insert(conversations)
			.values({ userId, title: 'Morning check-in' })
			.returning();
		conversationId = conversation.id;
		await createMessage({
			conversationId,
			role: 'user',
			content: USER_TEXT,
			emotionLabel: 'tired',
			moodScore: -1,
			emotionConfidence: 0.73
		});
		await createMessage({
			conversationId,
			role: 'assistant',
			content: ASSISTANT_TEXT,
			provider: 'groq',
			model: 'test-model'
		});
	});

	afterAll(async () => {
		if (userId) await db.delete(users).where(eq(users.id, userId));
		vi.unstubAllEnvs();
		setTestKeyOverride(null);
		await closeDatabase();
	});

	it('returns the complete JSON export with download headers', async () => {
		const response = await GET(exportEvent());
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json');
		expect(response.headers.get('content-disposition')).toMatch(
			/^attachment; filename="moonday-export-\d{4}-\d{2}-\d{2}\.json"$/
		);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(response.headers.get('x-content-type-options')).toBe('nosniff');

		const body = await response.json();
		expect(body.app).toEqual({ name: 'MOONDAY', schemaVersion: 1 });
		expect(body.profile).toEqual({
			name: 'Noah',
			bio: 'Night owl',
			occupation: 'Designer',
			preferences: {}
		});
		expect(body.undecryptableRows).toBe(0);
		expect(body.memories).toHaveLength(1);
		expect(body.memories[0]).toMatchObject({ title: 'Walks help', content: MEMORY_TEXT });
		expect(body.moodLogs).toHaveLength(1);
		expect(body.moodLogs[0]).toMatchObject({ moodLabel: 'tired', moodScore: -1, note: 'Slow day' });
		expect(body.dailyReflections).toHaveLength(1);
		expect(body.weeklyReflections).toHaveLength(1);
		expect(body.weeklyReflections[0]).toMatchObject({
			weekStart: '2026-09-28',
			whatHelped: 'Walks'
		});
		expect(body.conversations).toHaveLength(1);

		const [conversation] = body.conversations;
		expect(conversation.title).toBe('Morning check-in');
		expect(conversation.messages).toHaveLength(2);
		const userMessage = conversation.messages.find((m: { role: string }) => m.role === 'user');
		expect(userMessage).toMatchObject({
			content: USER_TEXT,
			emotionLabel: 'tired',
			moodScore: -1
		});
		expect(userMessage.emotionConfidence).toBeCloseTo(0.73, 5);
		expect(conversation.messages.map((m: { content: string }) => m.content)).toContain(
			ASSISTANT_TEXT
		);
		// No user ids beyond the records themselves.
		expect(JSON.stringify(body)).not.toContain(userId);
	});

	it('returns Markdown when asked', async () => {
		const response = await GET(exportEvent('?format=markdown'));
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
		expect(response.headers.get('content-disposition')).toMatch(/\.md"$/);
		const md = await response.text();
		expect(md).toContain('# MOONDAY export');
		expect(md).toContain(`**You:**\n> ${USER_TEXT}`);
		expect(md).toContain(`**MOONDAY:**\n> ${ASSISTANT_TEXT}`);
	});

	it('rejects cross-site requests and unknown formats', async () => {
		const crossSite = await GET(exportEvent('', { 'Sec-Fetch-Site': 'cross-site' }));
		expect(crossSite.status).toBe(403);
		const sameOrigin = await GET(exportEvent('', { 'Sec-Fetch-Site': 'same-origin' }));
		expect(sameOrigin.status).toBe(200);
		const badFormat = await GET(exportEvent('?format=csv'));
		expect(badFormat.status).toBe(400);
	});

	it('never includes secrets, the database URL or embeddings', async () => {
		const jsonText = JSON.stringify(await (await GET(exportEvent())).json());
		const md = await (await GET(exportEvent('?format=markdown'))).text();
		const databaseUrl = getRuntimeEnvironment().DATABASE_URL;
		expect(databaseUrl).toBeTruthy();
		const forbidden = [SENTINEL_KEY, databaseUrl as string, ...Object.values(SENTINEL_SECRETS)];
		for (const output of [jsonText, md]) {
			for (const value of forbidden) expect(output).not.toContain(value);
			expect(output.toLowerCase()).not.toContain('embedding');
		}
	});

	it('returns stored plaintext, not ciphertext, for content created via createMessage', async () => {
		const data = await collectUserExport(userId);
		const contents = data.conversations[0].messages.map((m) => m.content);
		expect(contents).toContain(USER_TEXT);
		for (const content of contents) expect(content).not.toMatch(/^[0-9a-f]{24}:[0-9a-f]{32}:/);
	});

	it('replaces an undecryptable row with a placeholder instead of failing', async () => {
		const extra = await createMessage({ conversationId, role: 'user', content: 'temporary' });
		// Well-formed iv:tag:cipher with a wrong auth tag: decrypt() throws on it
		// (malformed values are passed through unchanged and would not exercise this).
		const corrupt = `${'a'.repeat(24)}:${'0'.repeat(32)}:${'b'.repeat(16)}`;
		await db.execute(sql`update messages set content = ${corrupt} where id = ${extra.id}`);
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			const data = await collectUserExport(userId);
			expect(data.undecryptableRows).toBe(1);
			const contents = data.conversations[0].messages.map((m) => m.content);
			expect(contents).toContain(UNDECRYPTABLE_PLACEHOLDER);
			expect(contents).toContain(USER_TEXT);

			// The route logs a count-only warning (no ids, no content).
			const response = await GET(exportEvent());
			expect(response.status).toBe(200);
			const records = warn.mock.calls.map((call) => JSON.parse(String(call[0])));
			const record = records.find((r) => r.event === 'export.undecryptable_rows');
			expect(record).toMatchObject({ level: 'warn', route: '/api/export', count: 1 });
			const logged = JSON.stringify(records);
			expect(logged).not.toContain(extra.id);
			expect(logged).not.toContain(USER_TEXT);
		} finally {
			warn.mockRestore();
			await db.delete(messages).where(eq(messages.id, extra.id));
		}
	});

	it('reads everything inside one read-only repeatable-read transaction', async () => {
		const transaction = vi.spyOn(db, 'transaction');
		try {
			await collectUserExport(userId);
			expect(transaction).toHaveBeenCalledTimes(1);
			expect(transaction.mock.calls[0][1]).toEqual({
				isolationLevel: 'repeatable read',
				accessMode: 'read only'
			});
		} finally {
			transaction.mockRestore();
		}
	});

	it('export includes synced preferences', async () => {
		// Its own user and profile: the shared default user's preferences stay untouched.
		const [own] = await db.insert(users).values({ displayName: 'Preferences user' }).returning();
		try {
			await db.insert(userProfiles).values({ id: own.id, name: 'Prefs' });
			expect(await updatePreferences(own.id, { proactiveCheckInTime: 'evening' })).toEqual({
				proactiveCheckInTime: 'evening'
			});
			const exported = await collectUserExport(own.id);
			expect(exported.profile.preferences).toEqual({ proactiveCheckInTime: 'evening' });
			expect(JSON.parse(JSON.stringify(exported)).profile.preferences).toEqual({
				proactiveCheckInTime: 'evening'
			});
		} finally {
			await db.delete(users).where(eq(users.id, own.id));
		}
	});

	it('returns 404 without creating a user when none exists', async () => {
		await db.delete(users);
		userId = '';
		const response = await GET(exportEvent());
		expect(response.status).toBe(404);
		expect(await db.select().from(users)).toHaveLength(0);
	});
});

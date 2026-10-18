import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { databaseAvailable } from './helpers/database';

/**
 * Terminal session helpers: pure formatting, conversation resolution against
 * the real database, and the stdout streaming loop with a mocked turn service.
 */

const turnControl = vi.hoisted(() => ({
	events: [] as Array<Record<string, unknown>>,
	hangAfter: -1
}));

vi.mock('$lib/server/chat/turn', () => ({
	runChatTurn: vi.fn(() => {
		const events = turnControl.events;
		const hangAfter = turnControl.hangAfter;
		return (async function* () {
			for (let i = 0; i < events.length; i++) {
				if (i === hangAfter) {
					await new Promise(() => {}); // never resolves; consumer must cancel
				}
				yield events[i];
			}
		})();
	})
}));

vi.mock('$env/dynamic/private', async (importOriginal) =>
	(await import('./helpers/env-mock')).mockPrivateEnv(
		(await importOriginal()) as { env: Record<string, string | undefined> },
		{
			ENCRYPTION_KEY: 'abcdefghijklmnopqrstuvwxyz123456'
		}
	)
);

import {
	formatRelativeTime,
	formatConversationHistory,
	resolveConversationFromRows,
	resolveConversation,
	runTurnToStdout,
	CLI_SAFETY_RESOURCE_LINE,
	type ConversationSummary
} from '../cli/session';
import { CliError } from '../cli/errors';
import { closeDatabase, db } from '../lib/server/db/client';
import { users, conversations } from '../lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { getOrCreateDefaultUser } from '../lib/server/chat/profiles';

describe('time and history formatting', () => {
	const now = new Date('2026-08-27T12:00:00Z');

	it('formats relative times like a terminal user expects', () => {
		expect(formatRelativeTime(new Date(now.getTime() - 20_000), now)).toBe('just now');
		expect(formatRelativeTime(new Date(now.getTime() - 2 * 60_000), now)).toBe('2m ago');
		expect(formatRelativeTime(new Date(now.getTime() - 3 * 3_600_000), now)).toBe('3h ago');
		expect(formatRelativeTime(new Date(now.getTime() - 30 * 3_600_000), now)).toBe('yesterday');
		expect(formatRelativeTime(new Date(now.getTime() - 3 * 86_400_000), now)).toBe('3d ago');
		expect(formatRelativeTime(new Date('2026-08-10T12:00:00Z'), now)).toBe('Aug 10');
		expect(formatRelativeTime(new Date('2025-12-25T12:00:00Z'), now)).toBe('Dec 25, 2025');
	});

	it('renders an empty history honestly', () => {
		expect(formatConversationHistory([])).toBe('No conversations yet.');
	});

	it('renders history rows with id prefix, age, and title', () => {
		const output = formatConversationHistory([
			{
				id: '82f1abcd-0000-0000-0000-000000000000',
				updatedAt: new Date(),
				title: 'systemd restart issue'
			} as never
		]);
		expect(output).toContain('82f1abcd');
		expect(output).toContain('systemd restart issue');
		expect(output.split('\n')[0]).toContain('Title');
	});

	it('extends displayed prefixes when history rows collide', () => {
		const output = formatConversationHistory([
			{
				id: '82f1abcd-0000-0000-0000-000000000000',
				updatedAt: new Date(),
				title: 'first'
			} as never,
			{
				id: '82f1abcd-1111-1111-1111-111111111111',
				updatedAt: new Date(),
				title: 'second'
			} as never
		]);

		expect(output).toContain('82f1abcd-0');
		expect(output).toContain('82f1abcd-1');
	});
});

describe('conversation reference resolution', () => {
	const rows = [
		{
			id: '82f1abcd-0000-0000-0000-000000000000',
			updatedAt: new Date('2026-08-27T12:00:00Z'),
			title: 'first'
		},
		{
			id: '82f1abcd-1111-1111-1111-111111111111',
			updatedAt: new Date('2026-08-27T11:00:00Z'),
			title: 'second'
		}
	] as unknown as ConversationSummary[];

	it('rejects ambiguous prefixes instead of guessing', () => {
		expect(() => resolveConversationFromRows(rows, '82f1abcd')).toThrow(
			/ambiguous.*Use more characters or the full id/
		);
	});

	it('accepts case-insensitive full ids and whitespace around references', () => {
		expect(resolveConversationFromRows(rows, ' 82F1ABCD-1111-1111-1111-111111111111 ').id).toBe(
			rows[1].id
		);
	});
});

describe.skipIf(!databaseAvailable)('conversation resolution', () => {
	beforeAll(async () => {
		await db.delete(users).where(eq(users.displayName, 'Local User'));
	});

	afterAll(async () => {
		await db.delete(users).where(eq(users.displayName, 'Local User'));
		await closeDatabase();
	});

	it('resolves by id prefix, by recency, and fails clearly', async () => {
		const user = await getOrCreateDefaultUser();
		const [older] = await db
			.insert(conversations)
			.values({ userId: user.id, title: 'older chat' })
			.returning();
		await db
			.update(conversations)
			.set({ updatedAt: new Date(Date.now() - 60_000) })
			.where(eq(conversations.id, older.id));
		const [newer] = await db
			.insert(conversations)
			.values({ userId: user.id, title: 'newer chat' })
			.returning();

		const byPrefix = await resolveConversation(older.id.slice(0, 8));
		expect(byPrefix.id).toBe(older.id);

		const latest = await resolveConversation();
		expect(latest.id).toBe(newer.id);

		await expect(resolveConversation('zzzzzz')).rejects.toThrow(CliError);
		await expect(resolveConversation('ab')).rejects.toThrow(/at least 4 characters/);
	});
});

describe('runTurnToStdout', () => {
	beforeEach(() => {
		turnControl.events = [];
		turnControl.hangAfter = -1;
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('writes only tokens to stdout and completes with conversation id', async () => {
		turnControl.events = [
			{
				type: 'start',
				conversationId: 'conv-1',
				userMessageId: 'u1',
				emotion: { primaryEmotion: 'neutral', moodScore: 0 },
				usedMemories: []
			},
			{ type: 'token', content: 'Hel' },
			{ type: 'token', content: 'lo' },
			{
				type: 'done',
				conversationId: 'conv-1',
				conversationTitle: 'T',
				assistantMessageId: 'a1',
				userMessageId: 'u1',
				provider: 'deepseek',
				model: 'm',
				pendingMemories: []
			}
		];
		const writes: string[] = [];
		vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
			writes.push(String(chunk));
			return true;
		}) as typeof process.stdout.write);

		const outcome = await runTurnToStdout({ message: 'hi' });
		expect(outcome).toEqual({ ok: true, cancelled: false, conversationId: 'conv-1' });
		expect(writes.join('')).toBe('Hello\n');
	});

	it('reports errors without a stack trace and keeps stdout clean', async () => {
		turnControl.events = [
			{
				type: 'start',
				conversationId: 'conv-2',
				userMessageId: 'u1',
				emotion: { primaryEmotion: 'neutral', moodScore: 0 },
				usedMemories: []
			},
			{ type: 'error', error: { code: 'AI_PROVIDER_TIMEOUT', message: 'too slow' } }
		];
		const writes: string[] = [];
		vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
			writes.push(String(chunk));
			return true;
		}) as typeof process.stdout.write);
		const errors: string[] = [];
		vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
			errors.push(args.join(' '));
		});

		const outcome = await runTurnToStdout({ message: 'hi' });
		expect(outcome.ok).toBe(false);
		expect(outcome.cancelled).toBe(false);
		expect(writes.join('')).toBe('');
		expect(errors.join('\n')).toContain('Error: too slow');
		expect(errors.join('\n')).not.toMatch(/^\s+at /m);
	});

	it('redacts provider secrets from normal and debug error output', async () => {
		turnControl.events = [
			{
				type: 'error',
				error: {
					code: 'PROVIDER_AUTH_ERROR',
					message: 'Authorization: Bearer normal-secret',
					detail: 'response x-api-key=debug-secret'
				}
			}
		];
		const errors: string[] = [];
		vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
			errors.push(args.join(' '));
		});

		await runTurnToStdout({ message: 'hi' }, { debug: true });

		const output = errors.join('\n');
		expect(output).not.toContain('normal-secret');
		expect(output).not.toContain('debug-secret');
		expect(output).toContain('[REDACTED]');
	});

	it('prints memory suggestions to stderr, not stdout', async () => {
		turnControl.events = [
			{
				type: 'start',
				conversationId: 'conv-3',
				userMessageId: 'u1',
				emotion: { primaryEmotion: 'neutral', moodScore: 0 },
				usedMemories: []
			},
			{ type: 'token', content: 'ok' },
			{
				type: 'done',
				conversationId: 'conv-3',
				conversationTitle: null,
				assistantMessageId: 'a1',
				userMessageId: 'u1',
				provider: 'deepseek',
				model: 'm',
				pendingMemories: [
					{ type: 'preference', title: 'Likes tea', content: 'c', importance: 3, confidence: 0.8 }
				]
			}
		];
		vi.spyOn(process.stdout, 'write').mockImplementation(
			(() => true) as typeof process.stdout.write
		);
		const errors: string[] = [];
		vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
			errors.push(args.join(' '));
		});

		await runTurnToStdout({ message: 'hi' });
		expect(errors.join('\n')).toContain('memory suggestion: "Likes tea"');
	});

	it('prints one plain resource line on stderr when the turn is safety-flagged', async () => {
		const doneEvent = {
			type: 'done',
			conversationId: 'conv-s',
			conversationTitle: null,
			assistantMessageId: 'a1',
			userMessageId: 'u1',
			provider: 'deepseek',
			model: 'm',
			pendingMemories: []
		};
		const startEvent = {
			type: 'start',
			conversationId: 'conv-s',
			userMessageId: 'u1',
			emotion: { primaryEmotion: 'sad', moodScore: -3 },
			usedMemories: []
		};
		const run = async (start: Record<string, unknown>) => {
			turnControl.events = [start, { type: 'token', content: 'I am here.' }, doneEvent];
			const writes: string[] = [];
			const errors: string[] = [];
			vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
				writes.push(String(chunk));
				return true;
			}) as typeof process.stdout.write);
			vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
				errors.push(args.join(' '));
			});
			await runTurnToStdout({ message: 'hi' });
			vi.restoreAllMocks();
			return { stdout: writes.join(''), stderr: errors };
		};

		const flagged = await run({
			...startEvent,
			safety: { flagged: true, category: 'self', language: 'en' }
		});
		expect(flagged.stdout).toBe('I am here.\n');
		expect(flagged.stderr).toEqual([CLI_SAFETY_RESOURCE_LINE]);
		expect(CLI_SAFETY_RESOURCE_LINE).toBe(
			'If you might be in danger, please reach someone you trust or local emergency services.'
		);

		const neutral = await run(startEvent);
		expect(neutral.stderr).not.toContain(CLI_SAFETY_RESOURCE_LINE);
	});

	it('cancels the turn when the abort signal fires mid-stream', async () => {
		turnControl.events = [
			{
				type: 'start',
				conversationId: 'conv-4',
				userMessageId: 'u1',
				emotion: { primaryEmotion: 'neutral', moodScore: 0 },
				usedMemories: []
			},
			{ type: 'token', content: 'partial' },
			{ type: 'token', content: 'never seen' }
		];
		turnControl.hangAfter = 2;
		vi.spyOn(process.stdout, 'write').mockImplementation(
			(() => true) as typeof process.stdout.write
		);

		const abort = new AbortController();
		setTimeout(() => abort.abort(), 20);
		const outcome = await runTurnToStdout({ message: 'hi' }, { signal: abort.signal });
		expect(outcome).toEqual({ ok: false, cancelled: true, conversationId: 'conv-4' });
	});

	it('does not consume events after the terminal done event', async () => {
		turnControl.events = [
			{ type: 'token', content: 'ok' },
			{
				type: 'done',
				conversationId: 'conv-5',
				conversationTitle: null,
				assistantMessageId: 'a1',
				userMessageId: 'u1',
				provider: 'deepseek',
				model: 'm',
				pendingMemories: []
			},
			{ type: 'token', content: 'must not be written' }
		];
		const writes: string[] = [];
		vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
			writes.push(String(chunk));
			return true;
		}) as typeof process.stdout.write);

		const outcome = await runTurnToStdout({ message: 'hi' });

		expect(outcome.ok).toBe(true);
		expect(writes.join('')).toBe('ok\n');
	});
});

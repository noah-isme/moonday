import { db } from '$lib/server/db';
import { client } from '$lib/server/db/client';
import { conversations } from '$lib/server/db/schema';
import { desc, eq } from 'drizzle-orm';
import { runChatTurn, type ChatTurnEvent, type ChatTurnOptions } from '$lib/server/chat/turn';
import { getOrCreateDefaultUser } from '$lib/server/chat/profiles';
import { CliError } from './errors';
import { registerCleanup } from './lifecycle';

// Closing the postgres client lets the process exit after the command finishes.
registerCleanup(() => client.end());

/**
 * Terminal-side helpers that bind the chat turn service to stdout and to the
 * shared conversation store. Conversations created here are the same records
 * the web client lists and continues.
 */

export type TurnOutcome = {
	ok: boolean;
	cancelled: boolean;
	conversationId?: string;
};

function abortError(): Error {
	return new DOMException('The operation was aborted', 'AbortError');
}

function isAbort(error: unknown): boolean {
	return error instanceof DOMException && error.name === 'AbortError';
}

function waitForAbort(signal: AbortSignal): Promise<never> {
	return new Promise((_, reject) => {
		if (signal.aborted) {
			reject(abortError());
			return;
		}
		signal.addEventListener('abort', () => reject(abortError()), { once: true });
	});
}

/**
 * Streams one chat turn to stdout. stdout carries only the assistant response,
 * so one-shot output stays composable (`moonday "q" | less`); diagnostics,
 * status, and memory-suggestion notes go to stderr.
 *
 * On abort (Ctrl+C) the turn generator is cancelled, which propagates into the
 * provider stream. Nothing partial is persisted, matching web semantics.
 */
export async function runTurnToStdout(
	options: ChatTurnOptions,
	io: { debug?: boolean; signal?: AbortSignal } = {}
): Promise<TurnOutcome> {
	const turn = runChatTurn(options);
	let conversationId: string | undefined;
	let wroteTokens = false;
	let failed = false;

	const next = () =>
		io.signal ? Promise.race([turn.next(), waitForAbort(io.signal)]) : turn.next();

	try {
		while (true) {
			const { done, value: event } = (await next()) as IteratorResult<ChatTurnEvent>;
			if (done) break;

			switch (event.type) {
				case 'start':
					conversationId = event.conversationId;
					if (io.debug) {
						console.error(`[debug] conversation ${event.conversationId}`);
						if (event.usedMemories.length) {
							console.error(
								`[debug] recalled memories: ${event.usedMemories.map((m) => m.title).join(', ')}`
							);
						}
					}
					break;
				case 'token':
					process.stdout.write(event.content);
					wroteTokens = true;
					break;
				case 'status':
					if (io.debug) console.error(`[status] ${event.message}`);
					break;
				case 'done':
					conversationId = event.conversationId;
					if (wroteTokens) process.stdout.write('\n');
					if (io.debug) {
						console.error(`[debug] provider=${event.provider} model=${event.model}`);
					}
					for (const memory of event.pendingMemories) {
						console.error(
							`moonday memory suggestion: "${memory.title}" [${memory.type}] — review in the web app to save.`
						);
					}
					break;
				case 'error':
					failed = true;
					if (wroteTokens) process.stdout.write('\n');
					console.error(`Error: ${event.error.message}`);
					if (io.debug && event.error.detail) console.error(`[debug] ${event.error.detail}`);
					break;
			}
			if (failed) break;
		}
	} catch (error) {
		if (isAbort(error)) {
			// Best-effort cleanup: the turn generator may be suspended inside a
			// provider read that only settles on network timeout, so don't block
			// the prompt on it. Nothing partial is persisted either way.
			void turn.return(undefined).catch(() => undefined);
			if (wroteTokens) process.stdout.write('\n');
			return { ok: false, cancelled: true, conversationId };
		}
		throw error;
	}

	return { ok: !failed, cancelled: false, conversationId };
}

export type ConversationSummary = typeof conversations.$inferSelect;

export async function listRecentConversations(limit = 20): Promise<ConversationSummary[]> {
	const user = await getOrCreateDefaultUser();
	return db
		.select()
		.from(conversations)
		.where(eq(conversations.userId, user.id))
		.orderBy(desc(conversations.updatedAt))
		.limit(limit);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolves a conversation by full id or unique id prefix. With no ref, returns
 * the most recently updated conversation — `moonday continue` with no argument.
 */
export async function resolveConversation(ref?: string): Promise<ConversationSummary> {
	const rows = await listRecentConversations(50);

	if (!ref) {
		const latest = rows[0];
		if (!latest) {
			throw new CliError('No conversations yet. Start one with: moonday');
		}
		return latest;
	}

	let matches: ConversationSummary[];
	if (UUID_PATTERN.test(ref)) {
		matches = rows.filter((row) => row.id === ref);
	} else {
		if (ref.length < 4) {
			throw new CliError('Conversation id prefixes need at least 4 characters.');
		}
		matches = rows.filter((row) => row.id.startsWith(ref.toLowerCase()));
	}

	if (matches.length === 0) {
		throw new CliError(
			`Conversation not found: ${ref}\nRun 'moonday history' to list conversations.`
		);
	}
	if (matches.length > 1) {
		throw new CliError(`Conversation id "${ref}" is ambiguous (${matches.length} matches).`);
	}
	return matches[0];
}

export function formatRelativeTime(date: Date, now = new Date()): string {
	const diffMs = now.getTime() - date.getTime();
	const minutes = Math.floor(diffMs / 60000);
	if (minutes < 1) return 'just now';
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	if (hours < 48) return 'yesterday';
	const days = Math.floor(hours / 24);
	if (days < 7) return `${days}d ago`;
	const sameYear = date.getFullYear() === now.getFullYear();
	return date.toLocaleDateString('en-US', {
		month: 'short',
		day: 'numeric',
		...(sameYear ? {} : { year: 'numeric' })
	});
}

export function formatConversationHistory(rows: ConversationSummary[]): string {
	if (rows.length === 0) {
		return 'No conversations yet.';
	}
	const idWidth = 8;
	const lines = rows.map((row) => {
		const id = row.id.slice(0, idWidth);
		const updated = formatRelativeTime(row.updatedAt).padEnd(14);
		const title = (row.title || '(untitled)').slice(0, 60);
		return `${id}  ${updated}  ${title}`;
	});
	return [`${'ID'.padEnd(idWidth)}  ${'Updated'.padEnd(14)}  Title`, ...lines].join('\n');
}

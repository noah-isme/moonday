import * as readline from 'node:readline';
import { desc, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { messages } from '$lib/server/db/schema';
import { aiRouter } from '$lib/server/ai/router';
import { getConfig } from '$lib/server/config';
import type { AIProviderName } from '$lib/server/ai/types';
import type { ExecutionContext } from '$lib/server/capabilities';
import { formatConfiguredChatDefault, inspectConfiguredChatDefaults, PROVIDER_NAMES } from './args';
import { CliError, redactSensitiveText, toCliError } from './errors';
import { parseDoctorCommandArgs, renderDoctorReport, runDoctor } from './doctor';
import {
	formatConversationHistory,
	formatRelativeTime,
	listRecentConversations,
	resolveConversation,
	runTurnToStdout
} from './session';

/**
 * Interactive terminal conversation. This is a thin client of the shared chat
 * turn service: it owns prompts, slash commands, and Ctrl+C/EOF handling —
 * never provider calls, persistence, or memory logic of its own.
 */

export type ReplSession = {
	conversationId?: string;
	provider?: AIProviderName;
	model?: string;
	memory: boolean;
	debug: boolean;
	/** Transient context (e.g. --file) applied to the first user turn only. */
	initialContext?: { text: string; label: string };
	initialExecutionContext?: ExecutionContext;
};

const INTERACTIVE_HELP = `Commands:
  /help                 Show this help
  /new                  Start a new conversation
  /history              List recent conversations
  /continue [id]        Continue a conversation (latest if omitted)
  /model [name]         Show or override the model for this session
  /provider [name]      Show or override the provider for this session
  /doctor [options]     Verify provider/model health without generating
  /memory [on|off]      Show or toggle memory recall for this session
  /clear                Clear the screen
  /exit                 Leave Moonday (Ctrl+D also works)

Ctrl+C cancels the current response; nothing partial is saved.`;

const PROMPT = '> ';
const CONTINUATION_PROMPT = '... ';

function currentModelLabel(session: ReplSession): string {
	return session.model ?? 'auto';
}

function printHeader(session: ReplSession) {
	console.log('MOONDAY');
	console.log('');
	console.log(`provider ${session.provider ?? 'auto'}`);
	console.log(`model   ${currentModelLabel(session)}`);
	console.log('mode    chat');
	console.log(`memory  ${session.memory ? 'on' : 'off'}`);
	if (session.initialContext) {
		console.log(`context ${session.initialContext.label} (first message only)`);
	}
	console.log('');
}

/** Reads one logical line; a trailing backslash continues onto the next line. */
async function ask(rl: readline.Interface): Promise<string | null> {
	let buffer = '';
	let prompt = PROMPT;
	for (;;) {
		const line = await new Promise<string | null>((resolve) => {
			const onClose = () => resolve(null);
			rl.once('close', onClose);
			rl.question(prompt, (answer) => {
				rl.removeListener('close', onClose);
				resolve(answer);
			});
		});
		if (line === null) return buffer.length ? buffer : null;
		if (line.endsWith('\\')) {
			buffer += `${line.slice(0, -1)}\n`;
			prompt = CONTINUATION_PROMPT;
			continue;
		}
		return buffer + line;
	}
}

async function showProviders(session: ReplSession) {
	const route = aiRouter.route('daily_chat');
	const defaults = inspectConfiguredChatDefaults(route);
	console.log('');
	console.log(`  configured default  ${formatConfiguredChatDefault(defaults)}`);
	for (const warning of getConfig().warnings) console.log(`  configuration warning  ${warning}`);
	for (const name of PROVIDER_NAMES) {
		const configured = aiRouter.isProviderAvailable(name);
		const notes: string[] = [];
		if (name === route.provider) notes.push('router route');
		if (name === defaults.configuredProvider) notes.push('configured default');
		if (name === session.provider) notes.push('current');
		console.log(
			`  ${name.padEnd(10)} ${(configured ? 'key configured' : 'not configured').padEnd(17)}${notes.length ? ` ${notes.join(', ')}` : ''}`
		);
	}
	if (!session.provider) console.log('  current    auto (router decides)');
	console.log('  note       Use /doctor to run a non-generation health check.');
	console.log('');
}

async function showModel(session: ReplSession) {
	const route = aiRouter.route('daily_chat');
	const defaults = inspectConfiguredChatDefaults(route);
	console.log('');
	console.log(`  current provider   ${session.provider ?? 'auto'}`);
	console.log(`  current model      ${currentModelLabel(session)}`);
	console.log(`  configured default ${formatConfiguredChatDefault(defaults)}`);
	console.log(`  router route       daily_chat → ${route.provider}/${route.model}`);
	for (const warning of getConfig().warnings) console.log(`  configuration warning ${warning}`);
	console.log('  note               Use /doctor to run a non-generation health check.');
	console.log('');
}

async function showDoctor(session: ReplSession, argv: string[]) {
	const parsed = parseDoctorCommandArgs(argv);
	const config = getConfig();
	const options = {
		...parsed,
		provider: parsed.all ? undefined : (parsed.provider ?? session.provider),
		model: parsed.all ? undefined : (parsed.model ?? session.model),
		debug: session.debug
	};
	const report = await runDoctor(config, options);
	const output = renderDoctorReport(report, session.debug);
	console.log(`\n${output.stdout}\n`);
	if (output.stderr) console.error(output.stderr);
}

export async function continueConversation(session: ReplSession, ref?: string) {
	const conversation = await resolveConversation(ref);
	session.conversationId = conversation.id;
	console.log(
		`\nContinuing: ${conversation.title || '(untitled)'} (${conversation.id.slice(0, 8)}, ${formatRelativeTime(conversation.updatedAt)})\n`
	);

	const recent = await db
		.select()
		.from(messages)
		.where(eq(messages.conversationId, conversation.id))
		.orderBy(desc(messages.createdAt))
		.limit(6);
	for (const message of recent.reverse()) {
		const speaker = message.role === 'user' ? 'you' : 'moonday';
		const singleLine = message.content.replace(/\s+/g, ' ').trim();
		const preview = singleLine.length > 100 ? `${singleLine.slice(0, 99)}…` : singleLine;
		console.log(`  ${speaker}: ${preview}`);
	}
	if (recent.length) console.log('');
}

async function handleCommand(input: string, session: ReplSession): Promise<boolean> {
	const [command, ...rest] = input.slice(1).split(/\s+/);
	const arg = rest.join(' ').trim() || undefined;

	switch (command) {
		case 'help':
			console.log(`\n${INTERACTIVE_HELP}\n`);
			return true;
		case 'new':
			session.conversationId = undefined;
			session.initialContext = undefined;
			session.initialExecutionContext = undefined;
			console.log('\nStarted a new conversation.\n');
			return true;
		case 'history':
			console.log(`\n${formatConversationHistory(await listRecentConversations())}\n`);
			return true;
		case 'continue':
			await continueConversation(session, arg);
			return true;
		case 'model':
			if (arg) {
				session.model = arg;
				console.log(`\nModel override set to "${arg}" for this session.\n`);
			} else {
				await showModel(session);
			}
			return true;
		case 'provider':
			if (arg) {
				if (!PROVIDER_NAMES.includes(arg as AIProviderName)) {
					console.error(
						`Unknown provider "${redactSensitiveText(arg)}". Available: ${PROVIDER_NAMES.join(', ')}.`
					);
				} else if (!aiRouter.isProviderAvailable(arg as AIProviderName)) {
					console.error(`Provider "${arg}" has no API key configured.`);
				} else {
					session.provider = arg as AIProviderName;
					console.log(`\nProvider override set to "${arg}" for this session.\n`);
				}
			} else {
				await showProviders(session);
			}
			return true;
		case 'doctor':
			await showDoctor(session, rest);
			return true;
		case 'memory':
			if (arg === 'on' || arg === 'off') {
				session.memory = arg === 'on';
				console.log(`\nMemory recall ${arg} for this session.\n`);
			} else if (arg) {
				console.error('Usage: /memory [on|off]');
			} else {
				console.log(`\nmemory  ${session.memory ? 'on' : 'off'}\n`);
			}
			return true;
		case 'clear':
			console.clear();
			return true;
		case 'exit':
		case 'quit':
			return false;
		default:
			console.error(`Unknown command: /${redactSensitiveText(command)}. Type /help for commands.`);
			return true;
	}
}

export async function startRepl(session: ReplSession): Promise<number> {
	const rl = readline.createInterface({
		input: process.stdin,
		output: process.stdout,
		terminal: true
	});

	let generating = false;
	let lastSigintAt = 0;
	let activeAbort: AbortController | null = null;

	// Ctrl+C reaches us through two channels: readline emits SIGINT while it
	// holds the pty in raw mode (awaiting input), and the OS delivers SIGINT to
	// the process when input is paused mid-generation. Route both to the same
	// place depending on state.
	rl.on('SIGINT', () => {
		if (generating) {
			activeAbort?.abort();
			return;
		}
		const now = Date.now();
		if (now - lastSigintAt < 1500) {
			rl.close();
			return;
		}
		lastSigintAt = now;
		console.log('\n(Ctrl+C again to exit, or Ctrl+D)');
		rl.prompt();
	});

	printHeader(session);

	try {
		for (;;) {
			const input = await ask(rl);
			if (input === null) break; // Ctrl+D — clean exit
			const trimmed = input.trim();
			if (!trimmed) continue;

			if (trimmed.startsWith('/')) {
				let keepGoing: boolean;
				try {
					keepGoing = await handleCommand(trimmed, session);
				} catch (error) {
					if (!(error instanceof CliError)) throw error;
					console.error(`Error: ${error.message}`);
					continue;
				}
				if (!keepGoing) break;
				continue;
			}

			generating = true;
			rl.pause();
			const abort = new AbortController();
			activeAbort = abort;
			const onSigint = () => abort.abort();
			process.once('SIGINT', onSigint);
			console.log('');

			let outcome;
			try {
				const transient = session.initialContext;
				outcome = await runTurnToStdout(
					{
						conversationId: session.conversationId,
						message: trimmed,
						provider: session.provider,
						model: session.model,
						enableMemoryRetrieval: session.memory,
						enableMemoryExtraction: session.memory,
						transientContext: transient?.text,
						transientContextLabel: transient?.label,
						executionContext: session.initialExecutionContext
					},
					{ debug: session.debug, signal: abort.signal }
				);
			} finally {
				process.removeListener('SIGINT', onSigint);
				activeAbort = null;
				session.initialContext = undefined;
				session.initialExecutionContext = undefined;
				generating = false;
				rl.resume();
			}

			if (outcome.cancelled) {
				console.error('(^C — response cancelled, nothing saved)');
			}
			if (outcome.conversationId && !session.conversationId) {
				session.conversationId = outcome.conversationId;
			}
			console.log('');
		}
	} catch (error) {
		const cliError = toCliError(error);
		console.error(`Error: ${cliError.message}`);
		return cliError.exitCode;
	} finally {
		rl.close();
	}

	return 0;
}

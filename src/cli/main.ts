import { parseArgs, USAGE, type CliOptions } from './args';
import { CliError, CliUsageError } from './errors';
import { gatherExplicitContext } from './context';

/**
 * Command dispatch for the MOONDAY terminal client. Heavy modules (database,
 * AI router) are imported lazily per command so `moonday --help` and provider
 * inspection stay fast and do not require a database.
 */

async function showProviders(): Promise<number> {
	const { aiRouter } = await import('$lib/server/ai/router');
	const { PROVIDER_NAMES } = await import('./args');
	const route = aiRouter.route('daily_chat');
	for (const name of PROVIDER_NAMES) {
		const available = aiRouter.isProviderAvailable(name);
		const note = name === route.provider ? '  (default route)' : '';
		console.log(`${name.padEnd(10)} ${available ? 'available' : 'unavailable'}${note}`);
	}
	const configuredDefault = process.env.DEFAULT_AI_PROVIDER;
	if (configuredDefault) {
		console.log(`\nDEFAULT_AI_PROVIDER=${configuredDefault}`);
	}
	return 0;
}

async function showModel(): Promise<number> {
	const { aiRouter } = await import('$lib/server/ai/router');
	const route = aiRouter.route('daily_chat');
	console.log(`daily_chat route: ${route.provider} / ${route.model}`);
	if (process.env.DEFAULT_AI_PROVIDER || process.env.DEFAULT_AI_MODEL) {
		console.log(
			`env default:      ${process.env.DEFAULT_AI_PROVIDER || '-'} / ${process.env.DEFAULT_AI_MODEL || '-'}`
		);
	}
	return 0;
}

async function showHistory(): Promise<number> {
	const { listRecentConversations, formatConversationHistory } = await import('./session');
	console.log(formatConversationHistory(await listRecentConversations()));
	return 0;
}

async function oneshot(options: CliOptions): Promise<number> {
	const context = await gatherExplicitContext({ stdin: process.stdin, files: options.files });
	for (const note of context.notes) console.error(note);

	const { runTurnToStdout } = await import('./session');
	const abort = new AbortController();
	const onSigint = () => abort.abort();
	process.once('SIGINT', onSigint);
	try {
		const outcome = await runTurnToStdout(
			{
				message: options.prompt!,
				provider: options.provider,
				model: options.model,
				enableMemoryRetrieval: options.memory,
				enableMemoryExtraction: options.memory,
				transientContext: context.text,
				transientContextLabel: context.label
			},
			{ debug: options.debug, signal: abort.signal }
		);
		if (outcome.cancelled) return 130;
		return outcome.ok ? 0 : 1;
	} finally {
		process.removeListener('SIGINT', onSigint);
	}
}

async function repl(options: CliOptions): Promise<number> {
	// A pipe without a question is almost certainly a mistake: stdin is context
	// data, and an interactive prompt cannot share the stream with it.
	if (!process.stdin.isTTY) {
		throw new CliUsageError(
			'Piped input needs a question.\nExample: journalctl -u api -n 100 | moonday "find the likely failure"'
		);
	}

	const context = await gatherExplicitContext({ files: options.files });
	for (const note of context.notes) console.error(note);

	const { startRepl } = await import('./repl');
	const session: import('./repl').ReplSession = {
		provider: options.provider,
		model: options.model,
		memory: options.memory,
		debug: options.debug,
		initialContext: context.text ? { text: context.text, label: context.label } : undefined
	};

	if (options.command === 'continue') {
		const { resolveConversation } = await import('./session');
		const conversation = await resolveConversation(options.conversationRef);
		session.conversationId = conversation.id;
		console.log(`Continuing: ${conversation.title || '(untitled)'}\n`);
	}
	return startRepl(session);
}

export async function main(argv: string[]): Promise<number> {
	let options: CliOptions;
	try {
		options = parseArgs(argv);
	} catch (error) {
		if (error instanceof CliUsageError) {
			console.error(`Error: ${error.message}`);
			console.error("Run 'moonday --help' for usage.");
			return 2;
		}
		throw error;
	}

	try {
		switch (options.command) {
			case 'help':
				console.log(USAGE);
				return 0;
			case 'provider':
				return await showProviders();
			case 'model':
				return await showModel();
			case 'history':
				return await showHistory();
			case 'oneshot':
				return await oneshot(options);
			case 'repl':
			case 'new':
			case 'continue':
				return await repl(options);
		}
	} catch (error) {
		if (error instanceof CliError) {
			console.error(`Error: ${error.message}`);
			return error.exitCode;
		}
		throw error;
	}
}

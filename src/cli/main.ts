import {
	formatConfiguredChatDefault,
	inspectConfiguredChatDefaults,
	parseArgs,
	PROVIDER_NAMES,
	USAGE,
	type CliOptions
} from './args';
import { CliUsageError, toCliError } from './errors';
import { gatherExplicitContext } from './context';
import {
	doctorOptionsFromCli,
	renderDoctorReport,
	runDoctor,
	type DoctorCommandOptions
} from './doctor';

/**
 * Command dispatch for the MOONDAY terminal client. Heavy modules (database,
 * AI router) are imported lazily per command so `moonday --help` and provider
 * inspection stay fast and do not require a database.
 */

async function showProviders(): Promise<number> {
	const { aiRouter } = await import('$lib/server/ai/router');
	const { getConfig } = await import('$lib/server/config');
	const route = aiRouter.route('daily_chat');
	const defaults = inspectConfiguredChatDefaults(route);
	console.log(`configured default: ${formatConfiguredChatDefault(defaults)}`);
	for (const warning of getConfig().warnings) console.log(`configuration warning: ${warning}`);
	for (const name of PROVIDER_NAMES) {
		const configured = aiRouter.isProviderAvailable(name);
		const notes: string[] = [];
		if (name === route.provider) notes.push('router route');
		if (name === defaults.configuredProvider) notes.push('configured default');
		console.log(
			`${name.padEnd(10)} ${(configured ? 'key configured' : 'not configured').padEnd(17)}${notes.length ? ` ${notes.join(', ')}` : ''}`
		);
	}
	console.log(
		"\nNote: this is configuration only. Use 'moonday doctor' to verify the selected model without generating a response."
	);
	return 0;
}

async function showModel(): Promise<number> {
	const { aiRouter } = await import('$lib/server/ai/router');
	const { getConfig } = await import('$lib/server/config');
	const route = aiRouter.route('daily_chat');
	const defaults = inspectConfiguredChatDefaults(route);
	console.log(`router route:       daily_chat → ${route.provider} / ${route.model}`);
	console.log(`configured default: ${formatConfiguredChatDefault(defaults)}`);
	for (const warning of getConfig().warnings) console.log(`configuration warning: ${warning}`);
	console.log(
		"model availability:  not probed; use 'moonday doctor' for a non-generation health check."
	);
	return 0;
}

async function showDoctor(options: DoctorCommandOptions): Promise<number> {
	const { getConfig, MoondayConfigError } = await import('$lib/server/config');
	let config: Awaited<ReturnType<typeof getConfig>>;
	try {
		config = getConfig();
	} catch (error) {
		if (error instanceof MoondayConfigError) throw new CliUsageError(error.message);
		throw error;
	}

	const abort = new AbortController();
	const onSigint = () => abort.abort();
	process.once('SIGINT', onSigint);
	try {
		const report = await runDoctor(config, { ...options, signal: abort.signal });
		const output = renderDoctorReport(report, options.debug);
		console.log(output.stdout);
		if (output.stderr) console.error(output.stderr);
		return report.exitCode;
	} finally {
		process.removeListener('SIGINT', onSigint);
	}
}

async function contextBudgetFor(options: Pick<CliOptions, 'provider' | 'model'>) {
	const { getConfig, getKnownModelContextTokens } = await import('$lib/server/config');
	const config = getConfig();
	const provider = options.provider ?? config.ai.defaultProvider;
	const model =
		options.model ??
		(provider === config.ai.defaultProvider
			? config.ai.defaultModel
			: config.ai.providers[provider].model);
	const modelContextTokens = getKnownModelContextTokens(provider, model);
	return modelContextTokens === undefined ? {} : { modelContextTokens };
}

async function showHistory(): Promise<number> {
	const { listRecentConversations, formatConversationHistory } = await import('./session');
	console.log(formatConversationHistory(await listRecentConversations()));
	return 0;
}

async function oneshot(options: CliOptions): Promise<number> {
	const context = await gatherExplicitContext({
		stdin: process.stdin,
		files: options.files,
		budget: await contextBudgetFor(options)
	});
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
				transientContextLabel: context.label,
				executionContext: context.executionContext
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

	const context = await gatherExplicitContext({
		files: options.files,
		budget: await contextBudgetFor(options)
	});
	for (const note of context.notes) console.error(note);

	const { continueConversation, startRepl } = await import('./repl');
	const session: import('./repl').ReplSession = {
		provider: options.provider,
		model: options.model,
		memory: options.memory,
		debug: options.debug,
		initialContext: context.text ? { text: context.text, label: context.label } : undefined,
		initialExecutionContext: context.executionContext
	};

	if (options.command === 'continue') {
		await continueConversation(session, options.conversationRef);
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
		const cliError = toCliError(error);
		console.error(`Error: ${cliError.message}`);
		return cliError.exitCode;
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
			case 'doctor':
				return await showDoctor(doctorOptionsFromCli(options));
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
		const cliError = toCliError(error);
		console.error(`Error: ${cliError.message}`);
		return cliError.exitCode;
	}
}

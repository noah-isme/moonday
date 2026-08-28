import type { AIProviderName } from '$lib/server/ai/types';
import { PROVIDER_NAMES as SHARED_PROVIDER_NAMES } from '../lib/config/provider-defaults';
import { CliUsageError, redactSensitiveText } from './errors';

export { CliUsageError };

/**
 * Pure command-line parsing for the MOONDAY terminal client. No I/O, no imports
 * from the server core beyond types — kept separate so it is cheap to test.
 */

export const PROVIDER_NAMES = SHARED_PROVIDER_NAMES satisfies readonly AIProviderName[];

export type ChatRoute = {
	provider: AIProviderName;
	model: string;
};

export type ConfiguredChatDefaults = {
	router: ChatRoute;
	configuredProvider?: string;
	configuredModel?: string;
	configuredProviderIsKnown: boolean;
};

/**
 * Reads the two CLI-visible defaults without deciding whether a provider or
 * model is reachable. Availability is a request-time/provider concern; this
 * helper only makes the configured-vs-router distinction explicit for UX.
 */
export function inspectConfiguredChatDefaults(
	router: ChatRoute,
	environment: Record<string, string | undefined> = process.env
): ConfiguredChatDefaults {
	const configuredProvider = environment.DEFAULT_AI_PROVIDER?.trim() || undefined;
	const configuredModel = environment.DEFAULT_AI_MODEL?.trim() || undefined;
	return {
		router,
		configuredProvider,
		configuredModel,
		configuredProviderIsKnown:
			!configuredProvider || PROVIDER_NAMES.includes(configuredProvider as AIProviderName)
	};
}

/** Formats configuration without implying that the provider has been probed. */
export function formatConfiguredChatDefault(defaults: ConfiguredChatDefaults): string {
	if (!defaults.configuredProvider && !defaults.configuredModel) {
		return `${defaults.router.provider} / ${defaults.router.model} (router route; no env override)`;
	}

	const provider = defaults.configuredProvider || `${defaults.router.provider} (router route)`;
	const model = defaults.configuredModel || '(provider default)';
	const validity = defaults.configuredProviderIsKnown ? '' : ' [invalid provider]';
	return `${provider} / ${model}${validity}`;
}

export type CliCommand =
	'repl' | 'oneshot' | 'new' | 'continue' | 'history' | 'model' | 'provider' | 'doctor' | 'help';

export type CliOptions = {
	command: CliCommand;
	/** Joined positional prompt for one-shot mode. */
	prompt?: string;
	/** Conversation id (or unique prefix) for `continue`. */
	conversationRef?: string;
	provider?: AIProviderName;
	model?: string;
	files: string[];
	memory: boolean;
	debug: boolean;
	doctorAll: boolean;
	doctorListModels: boolean;
};

export const USAGE = `MOONDAY — personal AI companion, terminal client

Usage:
  moonday                        Start an interactive conversation
  moonday "question"             Ask one question and exit
  command | moonday "question"   Use piped output as context for the question

Commands:
  new                            Start a new conversation (interactive)
  continue [id]                  Continue a conversation (latest if omitted)
  history                        List recent conversations
  model                          Show current model routing
  provider                       List AI providers and availability
  doctor                         Check the configured provider/model (no generation)

Options:
  --model <name>                 Override the routed model
  --provider <name>              Override the provider (${PROVIDER_NAMES.join(', ')})
  --file <path>                  Attach a file as context (repeatable)
  --all                          Check every provider with a configured model (doctor)
  --list-models                  Print provider-discovered model ids (doctor)
  --no-memory                    Disable memory recall for this session
  --debug                        Print debug information to stderr
  -h, --help                     Show this help

Interactive commands:
  /help /new /history /continue /model /provider /doctor /memory /clear /exit

Chat mode is conversation only. Moonday reads only explicitly supplied stdin or
--file context; that untrusted context does not grant shell, filesystem, browser,
tool, or device-control permission.`;

const COMMAND_WORDS = new Set([
	'new',
	'continue',
	'history',
	'model',
	'provider',
	'doctor',
	'help'
]);

function readFlagValue(flag: string, inline: string | undefined, next: () => string | undefined) {
	if (inline !== undefined) {
		if (inline.length === 0 || (inline.startsWith('-') && inline !== '-')) {
			throw new CliUsageError(`Option ${flag} requires a value.`);
		}
		return inline;
	}
	const value = next();
	if (value === undefined || value.length === 0 || (value.startsWith('-') && value !== '-')) {
		throw new CliUsageError(`Option ${flag} requires a value.`);
	}
	return value;
}

export function parseArgs(argv: string[]): CliOptions {
	const options: CliOptions = {
		command: 'repl',
		files: [],
		memory: true,
		debug: false,
		doctorAll: false,
		doctorListModels: false
	};
	const positionals: string[] = [];

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--') {
			positionals.push(...argv.slice(i + 1));
			break;
		}
		if (arg.startsWith('--')) {
			const eqIndex = arg.indexOf('=');
			const name = eqIndex === -1 ? arg : arg.slice(0, eqIndex);
			const inline = eqIndex === -1 ? undefined : arg.slice(eqIndex + 1);
			const next = () => argv[++i];

			switch (name) {
				case '--help':
					options.command = 'help';
					break;
				case '--debug':
					options.debug = true;
					break;
				case '--all':
					options.doctorAll = true;
					break;
				case '--list-models':
					options.doctorListModels = true;
					break;
				case '--memory':
					options.memory = true;
					break;
				case '--no-memory':
					options.memory = false;
					break;
				case '--model':
					options.model = readFlagValue(name, inline, next);
					break;
				case '--provider': {
					const value = readFlagValue(name, inline, next);
					if (!PROVIDER_NAMES.includes(value as AIProviderName)) {
						throw new CliUsageError(
							`Unknown provider "${redactSensitiveText(value)}". Available: ${PROVIDER_NAMES.join(', ')}.`
						);
					}
					options.provider = value as AIProviderName;
					break;
				}
				case '--file':
					options.files.push(readFlagValue(name, inline, next));
					break;
				default:
					throw new CliUsageError(`Unknown option "${name}".`);
			}
			continue;
		}
		if (arg === '-h') {
			options.command = 'help';
			continue;
		}
		if (arg.startsWith('-') && arg !== '-') {
			throw new CliUsageError(`Unknown option "${arg}".`);
		}
		positionals.push(arg);
	}

	if (options.command === 'help') return options;

	const [first, ...rest] = positionals;
	if (first && COMMAND_WORDS.has(first)) {
		switch (first) {
			case 'help':
				options.command = 'help';
				return options;
			case 'history':
			case 'model':
			case 'provider':
			case 'new':
				if (rest.length > 0) {
					throw new CliUsageError(`Command "${first}" does not take arguments.`);
				}
				options.command = first;
				return options;
			case 'doctor':
				if (rest.length > 0) {
					throw new CliUsageError('Command "doctor" does not take positional arguments.');
				}
				if (options.doctorAll && (options.provider !== undefined || options.model !== undefined)) {
					throw new CliUsageError('Option --all cannot be combined with --provider or --model.');
				}
				options.command = 'doctor';
				return options;
			case 'continue':
				if (rest.length > 1) {
					throw new CliUsageError('Command "continue" takes at most one conversation id.');
				}
				options.command = 'continue';
				options.conversationRef = rest[0];
				return options;
		}
	}

	if (options.doctorAll || options.doctorListModels) {
		throw new CliUsageError(
			'Options --all and --list-models are only valid with the doctor command.'
		);
	}

	if (first !== undefined) {
		options.command = 'oneshot';
		options.prompt = positionals.join(' ').trim();
		if (!options.prompt) {
			throw new CliUsageError('Message cannot be empty.');
		}
		return options;
	}

	options.command = 'repl';
	return options;
}

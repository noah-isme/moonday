import type { AIProviderName } from '$lib/server/ai/types';
import { CliUsageError } from './errors';

export { CliUsageError };

/**
 * Pure command-line parsing for the MOONDAY terminal client. No I/O, no imports
 * from the server core beyond types — kept separate so it is cheap to test.
 */

export const PROVIDER_NAMES: readonly AIProviderName[] = ['deepseek', 'claude', 'groq', 'kiwi'];

export type CliCommand =
	'repl' | 'oneshot' | 'new' | 'continue' | 'history' | 'model' | 'provider' | 'help';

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

Options:
  --model <name>                 Override the routed model
  --provider <name>              Override the provider (${PROVIDER_NAMES.join(', ')})
  --file <path>                  Attach a file as context (repeatable)
  --no-memory                    Disable memory recall for this session
  --debug                        Print debug information to stderr
  -h, --help                     Show this help

Interactive commands:
  /help /new /history /continue /model /provider /memory /clear /exit

Chat mode is conversation only: Moonday does not read files, run shell
commands, or use tools unless you explicitly provide context (stdin, --file).`;

const COMMAND_WORDS = new Set(['new', 'continue', 'history', 'model', 'provider', 'help']);

function readFlagValue(flag: string, inline: string | undefined, next: () => string | undefined) {
	if (inline !== undefined) return inline;
	const value = next();
	if (value === undefined) {
		throw new CliUsageError(`Option ${flag} requires a value.`);
	}
	return value;
}

export function parseArgs(argv: string[]): CliOptions {
	const options: CliOptions = {
		command: 'repl',
		files: [],
		memory: true,
		debug: false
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
							`Unknown provider "${value}". Available: ${PROVIDER_NAMES.join(', ')}.`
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
			case 'continue':
				if (rest.length > 1) {
					throw new CliUsageError('Command "continue" takes at most one conversation id.');
				}
				options.command = 'continue';
				options.conversationRef = rest[0];
				return options;
		}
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

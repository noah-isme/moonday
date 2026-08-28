import { describe, it, expect } from 'vitest';
import {
	formatConfiguredChatDefault,
	inspectConfiguredChatDefaults,
	parseArgs,
	CliUsageError
} from '../cli/args';

describe('CLI argument parsing', () => {
	it('defaults to interactive repl with no arguments', () => {
		const options = parseArgs([]);
		expect(options.command).toBe('repl');
		expect(options.memory).toBe(true);
		expect(options.files).toEqual([]);
		expect(options.debug).toBe(false);
	});

	it('parses a one-shot prompt from a single positional', () => {
		const options = parseArgs(['explain Linux namespaces']);
		expect(options.command).toBe('oneshot');
		expect(options.prompt).toBe('explain Linux namespaces');
	});

	it('joins multiple positionals into one prompt', () => {
		const options = parseArgs(['explain', 'Linux', 'namespaces']);
		expect(options.command).toBe('oneshot');
		expect(options.prompt).toBe('explain Linux namespaces');
	});

	it('parses subcommands', () => {
		expect(parseArgs(['history']).command).toBe('history');
		expect(parseArgs(['new']).command).toBe('new');
		expect(parseArgs(['model']).command).toBe('model');
		expect(parseArgs(['provider']).command).toBe('provider');
	});

	it('parses continue with and without a conversation reference', () => {
		expect(parseArgs(['continue'])).toMatchObject({
			command: 'continue',
			conversationRef: undefined
		});
		expect(parseArgs(['continue', '82f1ab'])).toMatchObject({
			command: 'continue',
			conversationRef: '82f1ab'
		});
	});

	it('parses flags in both separated and inline forms', () => {
		expect(parseArgs(['--model', 'gpt-x', 'hi'])).toMatchObject({ model: 'gpt-x', prompt: 'hi' });
		expect(parseArgs(['--model=gpt-x', 'hi'])).toMatchObject({ model: 'gpt-x' });
		expect(parseArgs(['--provider', 'groq', 'hi'])).toMatchObject({ provider: 'groq' });
		expect(parseArgs(['--provider=kiwi'])).toMatchObject({ provider: 'kiwi' });
		expect(parseArgs(['--no-memory'])).toMatchObject({ memory: false });
		expect(parseArgs(['--memory'])).toMatchObject({ memory: true });
		expect(parseArgs(['--debug'])).toMatchObject({ debug: true });
		expect(parseArgs(['--file', 'a.ts', '--file=b.ts', 'hi']).files).toEqual(['a.ts', 'b.ts']);
	});

	it('supports -- to separate flags from the prompt', () => {
		const options = parseArgs(['--', '--not-a-flag']);
		expect(options.command).toBe('oneshot');
		expect(options.prompt).toBe('--not-a-flag');
	});

	it('treats -h and --help as the help command', () => {
		expect(parseArgs(['-h']).command).toBe('help');
		expect(parseArgs(['--help']).command).toBe('help');
	});

	it('rejects unknown options', () => {
		expect(() => parseArgs(['--nope'])).toThrow(CliUsageError);
		expect(() => parseArgs(['-x'])).toThrow(CliUsageError);
	});

	it('rejects unknown providers with a helpful message', () => {
		expect(() => parseArgs(['--provider', 'openai'])).toThrow(/Unknown provider "openai"/);
	});

	it('rejects missing flag values', () => {
		expect(() => parseArgs(['--model'])).toThrow(/requires a value/);
		expect(() => parseArgs(['--model='])).toThrow(/requires a value/);
		expect(() => parseArgs(['--model', '--debug'])).toThrow(/requires a value/);
		expect(() => parseArgs(['--file'])).toThrow(/requires a value/);
	});

	it('rejects arguments to argument-less commands', () => {
		expect(() => parseArgs(['history', 'extra'])).toThrow(CliUsageError);
		expect(() => parseArgs(['continue', 'a', 'b'])).toThrow(CliUsageError);
	});

	it('rejects empty prompts', () => {
		expect(() => parseArgs(['   '])).toThrow(/empty/i);
	});

	it('labels configured provider/model defaults separately from the router route', () => {
		const defaults = inspectConfiguredChatDefaults(
			{ provider: 'deepseek', model: 'deepseek-chat' },
			{ DEFAULT_AI_PROVIDER: 'groq', DEFAULT_AI_MODEL: 'openai/gpt-oss-20b' }
		);

		expect(formatConfiguredChatDefault(defaults)).toBe('groq / openai/gpt-oss-20b');
	});

	it('marks an invalid configured provider without pretending it is usable', () => {
		const defaults = inspectConfiguredChatDefaults(
			{ provider: 'deepseek', model: 'deepseek-chat' },
			{ DEFAULT_AI_PROVIDER: 'not-a-provider', DEFAULT_AI_MODEL: 'model-x' }
		);

		expect(defaults.configuredProviderIsKnown).toBe(false);
		expect(formatConfiguredChatDefault(defaults)).toContain('[invalid provider]');
	});
});

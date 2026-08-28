import { describe, expect, it } from 'vitest';
import {
	DEFAULT_AI_MODEL,
	DEFAULT_AI_PROVIDER,
	MoondayConfigError,
	loadConfig,
	validateModelIdentifier
} from './index';

describe('framework-neutral Moonday configuration', () => {
	it('provides the reliable Groq default without requiring an environment file', () => {
		const config = loadConfig({});

		expect(config.ai.defaultProvider).toBe(DEFAULT_AI_PROVIDER);
		expect(config.ai.defaultModel).toBe(DEFAULT_AI_MODEL);
		expect(config.ai.providers.groq.model).toBe(DEFAULT_AI_MODEL);
	});

	it('keeps provider-specific models separate from the configured default model', () => {
		const config = loadConfig({
			DEFAULT_AI_PROVIDER: 'groq',
			DEFAULT_AI_MODEL: DEFAULT_AI_MODEL,
			DEEPSEEK_MODEL: 'deepseek-reasoner-test',
			CLAUDE_MODEL: 'claude-test-model',
			KIWI_MODEL: 'kiwi-test-model'
		});

		expect(config.ai.providers.groq.model).toBe(DEFAULT_AI_MODEL);
		expect(config.ai.providers.deepseek.model).toBe('deepseek-reasoner-test');
		expect(config.ai.providers.claude.model).toBe('claude-test-model');
		expect(config.ai.providers.kiwi.model).toBe('kiwi-test-model');
	});

	it('migrates the retired Groq default to a known same-provider model', () => {
		const config = loadConfig({
			DEFAULT_AI_PROVIDER: 'groq',
			DEFAULT_AI_MODEL: 'llama-3.3-70b-versatile'
		});

		expect(config.ai.defaultModel).toBe(DEFAULT_AI_MODEL);
		expect(config.warnings).toEqual([
			expect.stringContaining('llama-3.3-70b-versatile')
			// The warning is intentionally non-secret and tells operators to update
			// their local environment file.
		]);
		expect(config.warnings[0]).toContain('openai/gpt-oss-20b');
	});

	it('uses current DeepSeek and Claude catalog defaults', () => {
		const config = loadConfig({});

		expect(config.ai.providers.deepseek.model).toBe('deepseek-v4-flash');
		expect(config.ai.providers.claude.model).toBe('claude-sonnet-5');
	});

	it('warns while migrating retired DeepSeek and Claude model settings in place', () => {
		const config = loadConfig({
			DEEPSEEK_MODEL: 'deepseek-chat',
			CLAUDE_MODEL: 'claude-3-5-sonnet-latest'
		});

		expect(config.ai.providers.deepseek.model).toBe('deepseek-v4-flash');
		expect(config.ai.providers.claude.model).toBe('claude-sonnet-5');
		expect(config.warnings).toEqual([
			expect.stringContaining('deepseek-chat'),
			expect.stringContaining('claude-3-5-sonnet-latest')
		]);
	});

	it('rejects an unknown configured default provider before routing', () => {
		expect(() => loadConfig({ DEFAULT_AI_PROVIDER: 'openai' })).toThrowError(
			new MoondayConfigError(
				'INVALID_DEFAULT_PROVIDER',
				'DEFAULT_AI_PROVIDER="openai" is unsupported. Choose one of: deepseek, claude, groq, kiwi.'
			)
		);
	});

	it('normalizes supported provider aliases and runtime URL values', () => {
		const config = loadConfig({
			DEFAULT_AI_PROVIDER: ' GROQ ',
			DEFAULT_AI_MODEL: ' openai/gpt-oss-20b ',
			KIWILLM_API_KEY: 'kiwi-alias-key',
			KIWI_BASE_URL: 'https://kiwi.example/v1/'
		});

		expect(config.ai.defaultProvider).toBe('groq');
		expect(config.ai.defaultModel).toBe(DEFAULT_AI_MODEL);
		expect(config.ai.providers.kiwi.apiKey).toBe('kiwi-alias-key');
		expect(config.ai.providers.kiwi.baseUrl).toBe('https://kiwi.example/v1');
	});

	it('rejects unsafe model identifiers while leaving remote availability to providers', () => {
		expect(() =>
			loadConfig({ DEFAULT_AI_PROVIDER: 'groq', DEFAULT_AI_MODEL: 'model\nwith-control' })
		).toThrow(/DEFAULT_AI_MODEL must be a single-line model identifier/);
	});

	it('validates runtime model overrides before a provider request', () => {
		expect(validateModelIdentifier('groq', ' openai/gpt-oss-20b ')).toBe('openai/gpt-oss-20b');
		expect(() => validateModelIdentifier('groq', 'model\nwith-control')).toThrow(
			/model override must be a single-line model identifier/
		);
	});
});

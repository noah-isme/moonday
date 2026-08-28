import {
	checkProviderHealth,
	type ProviderHealthResult as CoreHealthResult
} from '$lib/server/ai/health';
import type { MoondayConfig } from '$lib/server/config';
import { PROVIDER_NAMES, type CliOptions } from './args';
import { CliUsageError, redactSensitiveText } from './errors';

export type DoctorProviderName = (typeof PROVIDER_NAMES)[number];
export type DoctorConfig = MoondayConfig;
export type DoctorStatus = CoreHealthResult['status'];
export type DoctorTarget = { provider: DoctorProviderName; model: string };
export type ProviderHealthResult = CoreHealthResult;

export type DoctorCommandOptions = {
	provider?: DoctorProviderName;
	model?: string;
	all: boolean;
	listModels: boolean;
	debug?: boolean;
	signal?: AbortSignal;
};

export type DoctorReport = {
	config: DoctorConfig;
	targets: readonly DoctorTarget[];
	results: readonly ProviderHealthResult[];
	all: boolean;
	listModels: boolean;
	cancelled: boolean;
	exitCode: 0 | 1;
};

export type DoctorOutput = { stdout: string; stderr: string };

type FetchImplementation = typeof globalThis.fetch;

export interface ProviderHealthApi {
	check(
		target: DoctorTarget,
		options: { listModels: boolean; signal?: AbortSignal }
	): Promise<ProviderHealthResult>;
}

export class DoctorCancelledError extends Error {
	constructor() {
		super('Provider health check cancelled.');
		this.name = 'DoctorCancelledError';
	}
}

function safeText(value: string): string {
	return redactSensitiveText(value.replace(/\s+/g, ' ').trim());
}

function readDoctorValue(
	flag: string,
	value: string | undefined,
	next: () => string | undefined
): string {
	const candidate = value ?? next();
	if (!candidate || (candidate.startsWith('-') && candidate !== '-')) {
		throw new CliUsageError(`Option ${flag} requires a value.`);
	}
	return candidate;
}

/** Parses arguments belonging to `doctor` and `/doctor`. */
export function parseDoctorCommandArgs(
	argv: string[]
): Omit<DoctorCommandOptions, 'debug' | 'signal'> {
	let provider: DoctorProviderName | undefined;
	let model: string | undefined;
	let all = false;
	let listModels = false;

	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		const equalIndex = arg.indexOf('=');
		const name = equalIndex === -1 ? arg : arg.slice(0, equalIndex);
		const inline = equalIndex === -1 ? undefined : arg.slice(equalIndex + 1);
		const next = () => argv[++index];

		switch (name) {
			case '--all':
				if (inline !== undefined) throw new CliUsageError('Option --all does not take a value.');
				all = true;
				break;
			case '--list-models':
				if (inline !== undefined) {
					throw new CliUsageError('Option --list-models does not take a value.');
				}
				listModels = true;
				break;
			case '--provider': {
				const value = readDoctorValue(name, inline, next);
				if (!PROVIDER_NAMES.includes(value as DoctorProviderName)) {
					throw new CliUsageError(
						`Unknown provider "${safeText(value)}". Available: ${PROVIDER_NAMES.join(', ')}.`
					);
				}
				provider = value as DoctorProviderName;
				break;
			}
			case '--model':
				model = readDoctorValue(name, inline, next);
				break;
			default:
				throw new CliUsageError(`Unknown doctor option "${safeText(arg)}".`);
		}
	}

	if (all && (provider !== undefined || model !== undefined)) {
		throw new CliUsageError('Option --all cannot be combined with --provider or --model.');
	}

	return { provider, model, all, listModels };
}

export function selectDoctorTargets(
	config: DoctorConfig,
	options: Pick<DoctorCommandOptions, 'provider' | 'model' | 'all'>
): DoctorTarget[] {
	if (options.all) {
		return PROVIDER_NAMES.map((provider) => ({
			provider,
			model: config.ai.providers[provider].model
		}));
	}

	const provider = options.provider ?? config.ai.defaultProvider;
	return [
		{
			provider,
			model:
				options.model ??
				(provider === config.ai.defaultProvider
					? config.ai.defaultModel
					: config.ai.providers[provider].model)
		}
	];
}

/** Thin CLI adapter over the shared, non-generation provider health boundary. */
export function createProviderHealthApi(
	config: DoctorConfig,
	dependencies: { fetch?: FetchImplementation; timeoutMs?: number } = {}
): ProviderHealthApi {
	return {
		async check(target, options) {
			try {
				const result = await checkProviderHealth({
					provider: target.provider,
					model: target.model,
					config,
					fetch: dependencies.fetch,
					timeoutMs: dependencies.timeoutMs,
					signal: options.signal
				});
				return options.listModels ? result : { ...result, models: undefined };
			} catch (error) {
				if (options.signal?.aborted) throw new DoctorCancelledError();
				throw error;
			}
		}
	};
}

export async function runDoctor(
	config: DoctorConfig,
	options: DoctorCommandOptions,
	api = createProviderHealthApi(config)
): Promise<DoctorReport> {
	const targets = selectDoctorTargets(config, options);
	try {
		const results = await Promise.all(
			targets.map((target) =>
				api.check(target, { listModels: options.listModels, signal: options.signal })
			)
		);
		return {
			config,
			targets,
			results,
			all: options.all,
			listModels: options.listModels,
			cancelled: false,
			exitCode: results.every((result) => result.status === 'available') ? 0 : 1
		};
	} catch (error) {
		if (!(error instanceof DoctorCancelledError)) throw error;
		return {
			config,
			targets,
			results: [],
			all: options.all,
			listModels: options.listModels,
			cancelled: true,
			exitCode: 1
		};
	}
}

function formatTarget(target: DoctorTarget): string {
	return `${safeText(target.provider)} / ${safeText(target.model)}`;
}

export function renderDoctorReport(report: DoctorReport, debug = false): DoctorOutput {
	const stdout: string[] = ['MOONDAY doctor'];
	stdout.push(
		`configured route: ${formatTarget({
			provider: report.config.ai.defaultProvider,
			model: report.config.ai.defaultModel
		})}`
	);
	if (report.all) stdout.push('scope: all providers');
	if (report.listModels) stdout.push('model catalogs: requested where supported');
	for (const warning of report.config.warnings) {
		stdout.push(`configuration warning: ${safeText(warning)}`);
	}

	if (report.cancelled) {
		stdout.push('cancelled: provider health checks stopped');
		return { stdout: stdout.join('\n'), stderr: '' };
	}

	const stderr: string[] = [];
	for (const result of report.results) {
		const duration = result.latencyMs === undefined ? '' : ` (${result.latencyMs}ms)`;
		stdout.push(
			`${result.status.padEnd(20)} ${formatTarget(result)}${duration} — ${result.message}`
		);
		if (report.listModels && result.models?.length) {
			stdout.push(`  models: ${result.models.map(safeText).join(', ')}`);
		}
		if (debug && result.debugDetail) {
			stderr.push(`[debug] ${formatTarget(result)} — ${safeText(result.debugDetail)}`);
		}
	}

	return { stdout: stdout.join('\n'), stderr: stderr.join('\n') };
}

export function doctorOptionsFromCli(
	options: Pick<CliOptions, 'provider' | 'model' | 'doctorAll' | 'doctorListModels' | 'debug'>
): DoctorCommandOptions {
	return {
		provider: options.provider,
		model: options.model,
		all: options.doctorAll,
		listModels: options.doctorListModels,
		debug: options.debug
	};
}

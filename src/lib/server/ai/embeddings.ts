export const EMBEDDING_MODEL_NAME = 'Xenova/all-MiniLM-L6-v2';
export const EMBEDDING_DIMENSION = 384;
export const EMBEDDING_CACHE_ENV = 'MOONDAY_TRANSFORMERS_CACHE';

export type EmbeddingFailurePhase = 'initialization' | 'inference' | 'invalid_output';

export class EmbeddingUnavailableError extends Error {
	readonly code = 'EMBEDDING_UNAVAILABLE' as const;
	readonly phase: EmbeddingFailurePhase;

	constructor(phase: EmbeddingFailurePhase, cause: unknown) {
		super(`Embedding service is unavailable during ${phase}.`);
		this.name = 'EmbeddingUnavailableError';
		this.phase = phase;
		this.cause = cause;
	}
}

export interface EmbeddingService {
	getEmbedding(text: string): Promise<number[]>;
}

export type FeatureExtractor = (
	text: string,
	options: { pooling: 'mean'; normalize: boolean }
) => Promise<{ data: ArrayLike<number> }>;

export type EmbeddingPipelineFactory = (
	task: 'feature-extraction',
	model: string,
	options: {
		device: 'cpu';
		session_options: {
			executionProviders: readonly string[];
			intraOpNumThreads: number;
			interOpNumThreads: number;
		};
	}
) => Promise<FeatureExtractor>;

const defaultPipelineFactory: EmbeddingPipelineFactory = async (task, model, options) => {
	const runtime = await loadTransformers();
	configureLoadedRuntime(runtime);
	return runtime.pipeline(task, model, options) as unknown as Promise<FeatureExtractor>;
};

type TransformersRuntime = {
	env: {
		logLevel: number;
		allowRemoteModels: boolean;
		allowLocalModels: boolean;
		useFS: boolean;
		useFSCache: boolean;
		useBrowserCache: boolean;
		cacheDir: string | null;
		backends: { onnx?: { wasm?: { numThreads?: number } } };
	};
	LogLevel: { ERROR: number };
};

async function loadTransformers(): Promise<{
	pipeline: (task: 'feature-extraction', model: string, options: unknown) => Promise<unknown>;
	env: TransformersRuntime['env'];
	LogLevel: TransformersRuntime['LogLevel'];
}> {
	// Keep the native ONNX binding out of SvelteKit/Vitest module evaluation.
	// It is only needed when an embedding is actually requested.
	return import('@huggingface/transformers') as Promise<{
		pipeline: (task: 'feature-extraction', model: string, options: unknown) => Promise<unknown>;
		env: TransformersRuntime['env'];
		LogLevel: TransformersRuntime['LogLevel'];
	}>;
}

function configureLoadedRuntime(runtime: TransformersRuntime): void {
	const { env, LogLevel } = runtime;
	env.logLevel = LogLevel.ERROR;
	env.allowRemoteModels = true;
	env.allowLocalModels = true;
	env.useFS = true;
	env.useFSCache = true;
	env.useBrowserCache = false;

	if (env.backends.onnx?.wasm) env.backends.onnx.wasm.numThreads = 1;

	const cacheDirectory =
		typeof process === 'undefined' ? undefined : process.env[EMBEDDING_CACHE_ENV];
	if (cacheDirectory?.trim()) env.cacheDir = cacheDirectory.trim();
}

/**
 * Keep local inference quiet and deterministic under Bun/Node. CPU with one
 * thread avoids the worker/blob initialization path that was intermittently
 * failing in the previous Transformers.js package.
 */
export async function configureEmbeddingRuntime(): Promise<void> {
	const runtime = await loadTransformers();
	configureLoadedRuntime(runtime);
}

function validateEmbedding(data: ArrayLike<number>): number[] {
	const embedding = Array.from(data);
	if (
		embedding.length !== EMBEDDING_DIMENSION ||
		embedding.some((value) => typeof value !== 'number' || !Number.isFinite(value))
	) {
		throw new Error(
			`Expected a finite ${EMBEDDING_DIMENSION}-dimension embedding, received ${embedding.length} values.`
		);
	}
	return embedding;
}

export class HuggingFaceEmbeddingService implements EmbeddingService {
	private extractorPromise: Promise<FeatureExtractor> | null = null;
	private readonly modelName: string;
	private readonly pipelineFactory: EmbeddingPipelineFactory;

	constructor(options: { modelName?: string; pipelineFactory?: EmbeddingPipelineFactory } = {}) {
		this.modelName = options.modelName ?? EMBEDDING_MODEL_NAME;
		this.pipelineFactory = options.pipelineFactory ?? defaultPipelineFactory;
	}

	private getExtractor(): Promise<FeatureExtractor> {
		if (!this.extractorPromise) {
			this.extractorPromise = this.pipelineFactory('feature-extraction', this.modelName, {
				device: 'cpu',
				session_options: {
					executionProviders: ['cpu'],
					intraOpNumThreads: 1,
					interOpNumThreads: 1
				}
			}).catch((cause) => {
				// A failed lazy initialization must not poison every later attempt.
				this.extractorPromise = null;
				throw new EmbeddingUnavailableError('initialization', cause);
			});
		}
		return this.extractorPromise;
	}

	async getEmbedding(text: string): Promise<number[]> {
		const extractor = await this.getExtractor();
		try {
			const output = await extractor(text, { pooling: 'mean', normalize: true });
			return validateEmbedding(output.data);
		} catch (cause) {
			this.extractorPromise = null;
			if (cause instanceof EmbeddingUnavailableError) throw cause;
			const phase: EmbeddingFailurePhase =
				cause instanceof Error && cause.message.includes('Expected a finite')
					? 'invalid_output'
					: 'inference';
			throw new EmbeddingUnavailableError(phase, cause);
		}
	}
}

/** Backwards-compatible export for callers that used the pre-migration name. */
export class XenovaEmbeddingService extends HuggingFaceEmbeddingService {}

export const embeddingService: EmbeddingService = new HuggingFaceEmbeddingService();

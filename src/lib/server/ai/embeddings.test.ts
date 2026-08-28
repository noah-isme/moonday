import { describe, expect, it, vi } from 'vitest';
import {
	EMBEDDING_DIMENSION,
	EMBEDDING_MODEL_NAME,
	EmbeddingUnavailableError,
	HuggingFaceEmbeddingService,
	type EmbeddingPipelineFactory
} from './embeddings';

function validExtractor(value = 0.25) {
	return async () => ({ data: new Float32Array(EMBEDDING_DIMENSION).fill(value) });
}

describe('HuggingFace embedding runtime', () => {
	it('uses the pinned model shape and conservative CPU session settings', async () => {
		const factory = vi.fn<EmbeddingPipelineFactory>(async () => validExtractor());
		const service = new HuggingFaceEmbeddingService({ pipelineFactory: factory });

		const embedding = await service.getEmbedding('a deterministic test sentence');

		expect(embedding).toHaveLength(EMBEDDING_DIMENSION);
		expect(factory).toHaveBeenCalledWith(
			'feature-extraction',
			EMBEDDING_MODEL_NAME,
			expect.objectContaining({
				device: 'cpu',
				session_options: {
					executionProviders: ['cpu'],
					intraOpNumThreads: 1,
					interOpNumThreads: 1
				}
			})
		);
	});

	it('resets a failed lazy initialization so a later request can retry', async () => {
		let attempts = 0;
		const factory = vi.fn<EmbeddingPipelineFactory>(async () => {
			attempts += 1;
			if (attempts === 1) throw new Error('native backend unavailable');
			return validExtractor(0.5);
		});
		const service = new HuggingFaceEmbeddingService({ pipelineFactory: factory });

		await expect(service.getEmbedding('first attempt')).rejects.toMatchObject({
			code: 'EMBEDDING_UNAVAILABLE',
			phase: 'initialization'
		});
		await expect(service.getEmbedding('second attempt')).resolves.toHaveLength(EMBEDDING_DIMENSION);
		expect(attempts).toBe(2);
	});

	it('wraps inference failures with a typed failure and permits reinitialization', async () => {
		let attempts = 0;
		const factory = vi.fn<EmbeddingPipelineFactory>(async () => {
			attempts += 1;
			if (attempts === 1)
				return async () => {
					throw new Error('inference failed');
				};
			return validExtractor(0.75);
		});
		const service = new HuggingFaceEmbeddingService({ pipelineFactory: factory });

		await expect(service.getEmbedding('inference failure')).rejects.toBeInstanceOf(
			EmbeddingUnavailableError
		);
		await expect(service.getEmbedding('retry')).resolves.toHaveLength(EMBEDDING_DIMENSION);
		expect(factory).toHaveBeenCalledTimes(2);
	});

	it('rejects non-384 or non-finite output instead of persisting invalid vectors', async () => {
		const service = new HuggingFaceEmbeddingService({
			pipelineFactory: async () => async () => ({
				data: new Float32Array([Number.NaN])
			})
		});

		await expect(service.getEmbedding('invalid output')).rejects.toMatchObject({
			code: 'EMBEDDING_UNAVAILABLE',
			phase: 'invalid_output'
		});
	});
});

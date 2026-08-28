import { open, stat } from 'node:fs/promises';
import path from 'node:path';
import { createCliChatExecutionContext, type ExecutionContext } from '../lib/server/capabilities';
import {
	DEFAULT_CONTEXT_BYTE_CAP,
	prepareTransientContext,
	truncateUtf8,
	type ContextBudgetOptions,
	type TransientContextSource,
	type TransientContextMetadata
} from '../lib/server/context/budget';
import { CliError } from './errors';

/**
 * Explicit user-provided context for the terminal client.
 *
 * Piped stdin and `--file` paths are the ONLY way outside data enters a chat
 * turn, and both are transient: they are handed to the model as untrusted
 * reference data for one response, never persisted, never fed to memory
 * extraction, and never treated as permission to do anything.
 */

/** Cap for a single context source and the combined transient context. */
export const MAX_CONTEXT_BYTES = DEFAULT_CONTEXT_BYTE_CAP;

const decoder = new TextDecoder();

export type ContextChunk = {
	text: string;
	truncated: boolean;
};

type ReadableLike = AsyncIterable<Uint8Array> & { isTTY?: boolean; pause?: () => void };

type DetailedContextChunk = ContextChunk & {
	bytesRead: number;
	/** Known only when the stream ended before the byte cap. */
	suppliedBytes?: number;
};

/**
 * Reads piped stdin when stdin is not a TTY. Returns null for an interactive
 * terminal (nothing piped in). Stops consuming once the cap is reached and
 * reports truncation instead of reading unbounded input.
 */
async function readPipedStdinDetailed(
	stream: ReadableLike = process.stdin as ReadableLike,
	limit = MAX_CONTEXT_BYTES
): Promise<DetailedContextChunk | null> {
	if (stream.isTTY) return null;
	if (limit <= 0) {
		return { text: '', truncated: true, bytesRead: 0, suppliedBytes: undefined };
	}

	const parts: Uint8Array[] = [];
	let received = 0;
	let observed = 0;
	let truncated = false;

	for await (const chunk of stream) {
		observed += chunk.byteLength;
		const remaining = limit - received;
		if (remaining <= 0) {
			truncated = true;
			break;
		}
		if (chunk.byteLength > remaining) {
			parts.push(chunk.subarray(0, remaining));
			truncated = true;
			break;
		}
		parts.push(chunk);
		received += chunk.byteLength;
	}
	stream.pause?.();

	const decoded = truncateUtf8(decoder.decode(Buffer.concat(parts)), limit);
	return {
		text: decoded.text,
		truncated,
		bytesRead: decoded.includedBytes,
		suppliedBytes: truncated ? undefined : observed
	};
}

export async function readPipedStdin(
	stream: ReadableLike = process.stdin as ReadableLike,
	limit = MAX_CONTEXT_BYTES
): Promise<ContextChunk | null> {
	const result = await readPipedStdinDetailed(stream, limit);
	return result ? { text: result.text, truncated: result.truncated } : null;
}

function looksBinary(buffer: Uint8Array): boolean {
	const sample = buffer.subarray(0, Math.min(buffer.length, 8192));
	return sample.includes(0);
}

/**
 * Reads explicitly named files only. Never walks directories, never infers
 * related files, never scans the repository.
 */
async function readFileContextDetailed(
	filePath: string,
	limit = MAX_CONTEXT_BYTES
): Promise<DetailedContextChunk> {
	const resolved = path.resolve(filePath);

	let info;
	try {
		info = await stat(resolved);
	} catch {
		throw new CliError(`File not found: ${filePath}`);
	}
	if (!info.isFile()) {
		throw new CliError(`Not a file: ${filePath}`);
	}

	const handle = await open(resolved, 'r');
	try {
		// `stat` already tells us whether the file exceeds the cap. Do not read an
		// extra byte: callers may apply a combined cap across many explicit files.
		const buffer = Buffer.alloc(Math.min(limit, info.size));
		const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
		const content = buffer.subarray(0, bytesRead);

		if (looksBinary(content)) {
			throw new CliError(`Unsupported binary file: ${filePath}`);
		}
		const truncated = info.size > limit;
		const decoded = truncateUtf8(decoder.decode(content), limit);
		return {
			text: decoded.text,
			truncated,
			bytesRead: decoded.includedBytes,
			suppliedBytes: info.size
		};
	} finally {
		await handle.close();
	}
}

export async function readFileContext(
	filePath: string,
	limit = MAX_CONTEXT_BYTES
): Promise<ContextChunk> {
	const result = await readFileContextDetailed(filePath, limit);
	return { text: result.text, truncated: result.truncated };
}

export type ExplicitContext = {
	/** Combined context text for the chat turn, or undefined when nothing was supplied. */
	text?: string;
	/** Human label for the source, e.g. "stdin" or "file". */
	label: string;
	/** Warnings worth surfacing to the user (e.g. truncation). */
	notes: readonly string[];
	/** Structured byte/token accounting for the transient block. */
	metadata: TransientContextMetadata;
	/** Normal CLI chat policy; input flags never enable general capabilities. */
	executionContext: ExecutionContext;
};

/**
 * Collects stdin and `--file` inputs into one transient context block.
 * Piped stdin that is empty or whitespace-only is treated as no context.
 */
export async function gatherExplicitContext(options: {
	stdin?: ReadableLike;
	files?: string[];
	budget?: ContextBudgetOptions;
}): Promise<ExplicitContext> {
	const sources: TransientContextSource[] = [];
	// Bound collection as well as final prompt size. Without this running
	// `--file` repeatedly could read 100 KiB per flag before the combined budget
	// had a chance to truncate the assembled context.
	let remainingBytes = Math.max(
		0,
		Math.min(MAX_CONTEXT_BYTES, options.budget?.maxBytes ?? MAX_CONTEXT_BYTES)
	);

	if (options.files?.length) {
		for (const file of options.files) {
			const result = await readFileContextDetailed(file, remainingBytes);
			sources.push({
				kind: 'file',
				name: path.basename(file),
				text: result.text.trimEnd(),
				suppliedBytes: result.suppliedBytes,
				truncated: result.truncated
			});
			remainingBytes = Math.max(0, remainingBytes - result.bytesRead);
		}
	}

	if (options.stdin) {
		const piped = await readPipedStdinDetailed(options.stdin, remainingBytes);
		if (piped && piped.text.trim()) {
			sources.push({
				kind: 'stdin',
				text: piped.text.trimEnd(),
				suppliedBytes: piped.suppliedBytes,
				truncated: piped.truncated
			});
		}
	}

	const prepared = prepareTransientContext(sources, options.budget);
	return {
		...prepared,
		executionContext: createCliChatExecutionContext({
			stdin: Boolean(options.stdin && !options.stdin.isTTY),
			explicitFile: Boolean(options.files?.length)
		})
	};
}

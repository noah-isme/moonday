import { open, stat } from 'node:fs/promises';
import path from 'node:path';
import { CliError } from './errors';

/**
 * Explicit user-provided context for the terminal client.
 *
 * Piped stdin and `--file` paths are the ONLY way outside data enters a chat
 * turn, and both are transient: they are handed to the model as untrusted
 * reference data for one response, never persisted, never fed to memory
 * extraction, and never treated as permission to do anything.
 */

/** Cap for a single context source so a pipe cannot exhaust memory. */
export const MAX_CONTEXT_BYTES = 100 * 1024;

const decoder = new TextDecoder();

export type ContextChunk = {
	text: string;
	truncated: boolean;
};

type ReadableLike = AsyncIterable<Uint8Array> & { isTTY?: boolean; pause?: () => void };

/**
 * Reads piped stdin when stdin is not a TTY. Returns null for an interactive
 * terminal (nothing piped in). Stops consuming once the cap is reached and
 * reports truncation instead of reading unbounded input.
 */
export async function readPipedStdin(
	stream: ReadableLike = process.stdin as ReadableLike,
	limit = MAX_CONTEXT_BYTES
): Promise<ContextChunk | null> {
	if (stream.isTTY) return null;

	const parts: Uint8Array[] = [];
	let received = 0;
	let truncated = false;

	for await (const chunk of stream) {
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

	const text = decoder.decode(Buffer.concat(parts));
	return { text, truncated };
}

function looksBinary(buffer: Uint8Array): boolean {
	const sample = buffer.subarray(0, Math.min(buffer.length, 8192));
	return sample.includes(0);
}

/**
 * Reads explicitly named files only. Never walks directories, never infers
 * related files, never scans the repository.
 */
export async function readFileContext(
	filePath: string,
	limit = MAX_CONTEXT_BYTES
): Promise<ContextChunk> {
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
		const buffer = Buffer.alloc(Math.min(limit + 1, info.size));
		const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
		const content = buffer.subarray(0, bytesRead);

		if (looksBinary(content)) {
			throw new CliError(`Unsupported binary file: ${filePath}`);
		}
		const truncated = info.size > limit;
		return { text: decoder.decode(content.subarray(0, limit)), truncated };
	} finally {
		await handle.close();
	}
}

export type ExplicitContext = {
	/** Combined context text for the chat turn, or undefined when nothing was supplied. */
	text?: string;
	/** Human label for the source, e.g. "stdin" or "file". */
	label: string;
	/** Warnings worth surfacing to the user (e.g. truncation). */
	notes: string[];
};

/**
 * Collects stdin and `--file` inputs into one transient context block.
 * Piped stdin that is empty or whitespace-only is treated as no context.
 */
export async function gatherExplicitContext(options: {
	stdin?: ReadableLike;
	files?: string[];
}): Promise<ExplicitContext> {
	const sections: string[] = [];
	const notes: string[] = [];
	const labels: string[] = [];

	if (options.files?.length) {
		for (const file of options.files) {
			const { text, truncated } = await readFileContext(file);
			sections.push(`--- ${path.basename(file)} ---\n${text.trimEnd()}`);
			if (truncated) {
				notes.push(`File truncated to ${MAX_CONTEXT_BYTES / 1024}KB: ${file}`);
			}
		}
		labels.push(options.files.length === 1 ? 'file' : 'files');
	}

	if (options.stdin) {
		const piped = await readPipedStdin(options.stdin);
		if (piped && piped.text.trim()) {
			sections.push(piped.text.trimEnd());
			labels.push('stdin');
			if (piped.truncated) {
				notes.push(`stdin truncated to ${MAX_CONTEXT_BYTES / 1024}KB.`);
			}
		}
	}

	return {
		text: sections.length ? sections.join('\n\n') : undefined,
		label: labels.join(' and ') || 'context',
		notes
	};
}

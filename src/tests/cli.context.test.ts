import { describe, it, expect } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	readPipedStdin,
	readFileContext,
	gatherExplicitContext,
	MAX_CONTEXT_BYTES
} from '../cli/context';
import { CliError } from '../cli/errors';

function fakeStream(chunks: string[], isTTY = false) {
	return {
		isTTY,
		pause: () => {},
		async *[Symbol.asyncIterator]() {
			for (const chunk of chunks) yield new TextEncoder().encode(chunk);
		}
	};
}

describe('piped stdin reading', () => {
	it('returns null for an interactive terminal (no pipe)', async () => {
		expect(await readPipedStdin(fakeStream(['ignored'], true))).toBeNull();
	});

	it('reads piped input fully', async () => {
		const result = await readPipedStdin(fakeStream(['hello ', 'world']));
		expect(result).toEqual({ text: 'hello world', truncated: false });
	});

	it('handles an empty pipe', async () => {
		const result = await readPipedStdin(fakeStream([]));
		expect(result).toEqual({ text: '', truncated: false });
	});

	it('truncates oversized input instead of reading unbounded data', async () => {
		const big = 'x'.repeat(MAX_CONTEXT_BYTES + 5000);
		const result = await readPipedStdin(fakeStream([big]));
		expect(result!.truncated).toBe(true);
		expect(Buffer.byteLength(result!.text)).toBeLessThanOrEqual(MAX_CONTEXT_BYTES);
	});

	it('stops consuming after the cap even across many chunks', async () => {
		const chunk = 'y'.repeat(60 * 1024);
		const result = await readPipedStdin(fakeStream([chunk, chunk, chunk]));
		expect(result!.truncated).toBe(true);
	});
});

describe('explicit file context', () => {
	let dir: string;

	it('reads an explicitly named file', async () => {
		dir = await mkdtemp(path.join(tmpdir(), 'moonday-cli-'));
		const file = path.join(dir, 'note.txt');
		await writeFile(file, 'file contents here');
		const result = await readFileContext(file);
		expect(result).toEqual({ text: 'file contents here', truncated: false });
		await rm(dir, { recursive: true });
	});

	it('fails cleanly for a missing file', async () => {
		await expect(readFileContext('/definitely/not/here.txt')).rejects.toThrow(/File not found/);
	});

	it('refuses directories instead of scanning them', async () => {
		dir = await mkdtemp(path.join(tmpdir(), 'moonday-cli-'));
		await expect(readFileContext(dir)).rejects.toThrow(/Not a file/);
		await rm(dir, { recursive: true });
	});

	it('rejects binary files', async () => {
		dir = await mkdtemp(path.join(tmpdir(), 'moonday-cli-'));
		const file = path.join(dir, 'blob.bin');
		await writeFile(file, Buffer.from([0x89, 0x50, 0x00, 0x4e, 0x47]));
		await expect(readFileContext(file)).rejects.toThrow(/binary/i);
		await rm(dir, { recursive: true });
	});

	it('truncates large files with a note-worthy flag', async () => {
		dir = await mkdtemp(path.join(tmpdir(), 'moonday-cli-'));
		const file = path.join(dir, 'big.txt');
		await writeFile(file, 'z'.repeat(MAX_CONTEXT_BYTES + 100));
		const result = await readFileContext(file);
		expect(result.truncated).toBe(true);
		expect(result.text.length).toBeLessThanOrEqual(MAX_CONTEXT_BYTES);
		await rm(dir, { recursive: true });
	});
});

describe('gatherExplicitContext', () => {
	let dir: string;

	it('combines files and stdin into labeled transient context', async () => {
		dir = await mkdtemp(path.join(tmpdir(), 'moonday-cli-'));
		const file = path.join(dir, 'a.txt');
		await writeFile(file, 'from file');
		const context = await gatherExplicitContext({
			files: [file],
			stdin: fakeStream(['from stdin'])
		});
		expect(context.text).toContain('from file');
		expect(context.text).toContain('from stdin');
		expect(context.label).toContain('file');
		expect(context.label).toContain('stdin');
		await rm(dir, { recursive: true });
	});

	it('treats whitespace-only piped stdin as no context', async () => {
		const context = await gatherExplicitContext({ stdin: fakeStream(['  \n ']) });
		expect(context.text).toBeUndefined();
	});

	it('reports truncation notes', async () => {
		const big = 'x'.repeat(MAX_CONTEXT_BYTES + 100);
		const context = await gatherExplicitContext({ stdin: fakeStream([big]) });
		expect(context.notes.some((note) => note.includes('truncated'))).toBe(true);
	});

	it('propagates file errors as CliError', async () => {
		await expect(gatherExplicitContext({ files: ['/missing/file.txt'] })).rejects.toThrow(CliError);
	});
});

import { describe, it, expect, vi, afterEach } from 'vitest';
import { MemoryStore, type Memory } from '$lib/stores/memory.svelte';
import { uiStore } from '$lib/stores/ui.svelte';

const fields = {
	type: 'preference' as const,
	title: 'Prefers short replies',
	content: 'The user prefers concise answers.',
	importance: 5,
	confidence: 0.9
};

const existing: Memory = { id: 'local-1', createdAt: '2026-07-01T00:00:00.000Z', ...fields };

function mockResponse(init: { ok: boolean; body?: unknown }) {
	vi.spyOn(globalThis, 'fetch').mockResolvedValue({
		ok: init.ok,
		json: async () => init.body ?? {}
	} as unknown as Response);
}

afterEach(() => {
	vi.restoreAllMocks();
	uiStore.clearNotice();
});

describe('memory store persistence integrity', () => {
	it('restores a deleted memory and warns when the server rejects the delete', async () => {
		const store = new MemoryStore();
		store.list = [existing];
		mockResponse({ ok: false, body: { error: { message: 'A database error occurred.' } } });

		const deleted = await store.deleteMemory('local-1');

		expect(deleted).toBe(false);
		expect(store.list).toEqual([existing]);
		expect(uiStore.notice?.tone).toBe('error');
		expect(uiStore.notice?.message).toContain('A database error occurred.');
	});

	it('keeps a deletion that the server accepted', async () => {
		const store = new MemoryStore();
		store.list = [existing];
		mockResponse({ ok: true, body: { success: true } });

		const deleted = await store.deleteMemory('local-1');

		expect(deleted).toBe(true);
		expect(store.list).toEqual([]);
	});

	it('adopts the id assigned by the server so later edits address the real row', async () => {
		const store = new MemoryStore();
		store.list = [];
		mockResponse({
			ok: true,
			body: { id: 'server-1', createdAt: '2026-07-02T00:00:00.000Z', ...fields }
		});

		const saved = await store.addMemory(fields);

		expect(saved).toBe(true);
		expect(store.list).toHaveLength(1);
		expect(store.list[0].id).toBe('server-1');
	});

	it('drops the optimistic memory and warns when the server refuses to save it', async () => {
		const store = new MemoryStore();
		store.list = [];
		mockResponse({
			ok: false,
			body: { error: { message: 'Confidence score must be at least 0.7 to save memory.' } }
		});

		const saved = await store.addMemory(fields);

		expect(saved).toBe(false);
		expect(store.list).toEqual([]);
		expect(uiStore.notice?.message).toContain('Confidence score must be at least 0.7');
	});

	it('rolls back an edit the server did not accept', async () => {
		const store = new MemoryStore();
		store.list = [existing];
		mockResponse({ ok: false, body: { error: { message: 'The server rejected this change.' } } });

		const updated = await store.updateMemory('local-1', { title: 'Something else' });

		expect(updated).toBe(false);
		expect(store.list[0].title).toBe(existing.title);
	});

	it('reports a failed load instead of silently showing stale memories', async () => {
		const store = new MemoryStore();
		vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

		const loaded = await store.loadMemories();

		expect(loaded).toBe(false);
		expect(uiStore.notice?.tone).toBe('error');
	});
});

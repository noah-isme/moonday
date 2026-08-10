import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatStore, type ChatMessage } from '$lib/stores/chat.svelte';

function message(id: string, createdAt: string): ChatMessage {
	return { id, role: 'user', content: id, createdAt, persisted: true };
}

describe('chat history pagination', () => {
	afterEach(() => vi.restoreAllMocks());

	it('prepends an older page, removes duplicates, and records whether more history exists', async () => {
		const store = new ChatStore();
		store.messages['conversation-1'] = [
			message('existing-1', '2026-07-29T10:00:00.000Z'),
			message('existing-2', '2026-07-29T11:00:00.000Z')
		];
		store.hasOlderMessages['conversation-1'] = true;

		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			new Response(
				JSON.stringify({
					messages: [
						message('older-1', '2026-07-29T08:00:00.000Z'),
						message('existing-1', '2026-07-29T10:00:00.000Z')
					],
					hasMore: false
				}),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			)
		);

		await expect(store.loadOlderMessages('conversation-1')).resolves.toBe(1);
		expect(store.messages['conversation-1'].map(({ id }) => id)).toEqual([
			'older-1',
			'existing-1',
			'existing-2'
		]);
		expect(store.hasOlderMessages['conversation-1']).toBe(false);
		expect(fetchSpy).toHaveBeenCalledWith(
			expect.stringContaining('before=2026-07-29T10%3A00%3A00.000Z')
		);
		expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining('beforeId=existing-1'));
	});

	it('does not request another page after reaching the beginning', async () => {
		const store = new ChatStore();
		store.messages['conversation-1'] = [message('first', '2026-07-29T08:00:00.000Z')];
		store.hasOlderMessages['conversation-1'] = false;
		const fetchSpy = vi.spyOn(globalThis, 'fetch');

		await expect(store.loadOlderMessages('conversation-1')).resolves.toBe(0);
		expect(fetchSpy).not.toHaveBeenCalled();
	});
});

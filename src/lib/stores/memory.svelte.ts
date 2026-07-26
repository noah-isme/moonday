import { browser } from '$app/environment';
import { SvelteDate } from 'svelte/reactivity';
import { uiStore } from './ui.svelte';

export interface Memory {
	id: string;
	type:
		| 'core_memory'
		| 'preference'
		| 'emotional_pattern'
		| 'project_memory'
		| 'relationship_context'
		| 'personal_goal'
		| 'recurring_problem'
		| 'reflection';
	title: string;
	content: string;
	importance: number; // 1-10
	confidence: number; // 0-1
	createdAt: string;
}

export interface MemorySuggestion extends Omit<Memory, 'id' | 'createdAt'> {
	sourceConversationId?: string;
	sourceMessageId?: string;
}

const DEFAULT_MEMORIES: Memory[] = [
	{
		id: 'm1',
		type: 'project_memory',
		title: 'Building MOONDAY AI companion',
		content:
			'User is building MOONDAY, a private daily AI companion with animated UI, voice features, and local database memory.',
		importance: 9,
		confidence: 0.95,
		createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString()
	},
	{
		id: 'm2',
		type: 'preference',
		title: 'Prefers practical coding advice',
		content:
			'The user prefers concise, practical coding guidance rather than excessive boilerplate or theoretical explanations.',
		importance: 7,
		confidence: 0.9,
		createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString()
	},
	{
		id: 'm3',
		type: 'emotional_pattern',
		title: 'Sluggish mornings, active nights',
		content:
			'User notes a pattern of feeling sluggish or tired in the morning, but high motivation and focus in the evening.',
		importance: 8,
		confidence: 0.85,
		createdAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString()
	}
];

export class MemoryStore {
	list = $state<Memory[]>([]);

	constructor() {
		if (browser) {
			const saved = localStorage.getItem('moonday_memories');
			if (saved) {
				try {
					this.list = JSON.parse(saved);
				} catch (e) {
					console.error('Failed to parse memories:', e);
					this.list = DEFAULT_MEMORIES;
				}
			} else {
				this.list = DEFAULT_MEMORIES;
				localStorage.setItem('moonday_memories', JSON.stringify(this.list));
			}
		}
	}

	saveToLocalStorage() {
		if (browser) {
			localStorage.setItem('moonday_memories', JSON.stringify(this.list));
		}
	}

	async loadMemories() {
		try {
			const response = await fetch('/api/memories');
			if (!response.ok) {
				uiStore.setNotice(
					'Could not load your memories. Showing the last copy MOONDAY has.',
					'error'
				);
				return false;
			}
			const data = await response.json();
			if (Array.isArray(data)) {
				this.list = data;
				this.saveToLocalStorage();
			}
			return true;
		} catch {
			uiStore.setNotice(
				'Could not reach the server. Showing the last copy of your memories.',
				'error'
			);
			return false;
		}
	}

	async addMemory(memory: Omit<Memory, 'id' | 'createdAt'>) {
		const optimistic: Memory = {
			...memory,
			id: crypto.randomUUID(),
			createdAt: new SvelteDate().toISOString()
		};
		const previous = this.list;
		this.list = [optimistic, ...this.list];
		this.saveToLocalStorage();

		const result = await this.syncWithBackend(memory, 'POST');
		if (!result.ok) {
			this.list = previous;
			this.saveToLocalStorage();
			uiStore.setNotice(`Memory not saved. ${result.message}`, 'error');
			return false;
		}

		// Adopt the row the server created: it owns the real ID, and later edits and
		// deletes address the memory by it. Keeping the locally generated UUID meant
		// every subsequent change silently targeted a row that did not exist.
		const created = result.body as Memory | undefined;
		if (created?.id) {
			this.list = [
				created,
				...this.list.filter((m) => m.id !== optimistic.id && m.id !== created.id)
			];
			this.saveToLocalStorage();
		}
		return true;
	}

	async saveSuggestion(suggestion: MemorySuggestion) {
		try {
			const response = await fetch('/api/memories', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(suggestion)
			});
			if (!response.ok) return false;
			const created = (await response.json()) as Memory;
			this.list = [created, ...this.list.filter((memory) => memory.id !== created.id)];
			this.saveToLocalStorage();
			return true;
		} catch {
			return false;
		}
	}

	async updateMemory(id: string, updatedFields: Partial<Omit<Memory, 'id' | 'createdAt'>>) {
		const target = this.list.find((m) => m.id === id);
		if (!target) return false;

		const previous = this.list;
		const updated = { ...target, ...updatedFields };
		this.list = this.list.map((m) => (m.id === id ? updated : m));
		this.saveToLocalStorage();

		const result = await this.syncWithBackend(updated, 'PUT');
		if (!result.ok) {
			this.list = previous;
			this.saveToLocalStorage();
			uiStore.setNotice(`Memory not updated. ${result.message}`, 'error');
			return false;
		}
		return true;
	}

	async deleteMemory(id: string) {
		const previous = this.list;
		this.list = this.list.filter((m) => m.id !== id);
		this.saveToLocalStorage();

		const result = await this.syncWithBackend({ id }, 'DELETE');
		if (!result.ok) {
			// Put it back rather than leaving the list disagreeing with the database,
			// where the memory would reappear on the next load with no explanation.
			this.list = previous;
			this.saveToLocalStorage();
			uiStore.setNotice(`Memory not deleted. ${result.message}`, 'error');
			return false;
		}
		return true;
	}

	async clearAllMemories() {
		try {
			const response = await fetch('/api/memories', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ clearMemories: true })
			});
			if (!response.ok) return false;
			this.list = [];
			this.saveToLocalStorage();
			return true;
		} catch {
			return false;
		}
	}

	/**
	 * Send a memory mutation to the server and report whether it actually persisted.
	 *
	 * The server rejects memories for ordinary reasons — confidence below 0.7,
	 * content flagged as sensitive — so a non-ok response is a normal outcome, not
	 * just a network fault. Both have to reach the caller: silently keeping a
	 * memory the server refused leaves the user believing it was saved.
	 */
	private async syncWithBackend(
		data: unknown,
		method: 'POST' | 'PUT' | 'DELETE'
	): Promise<{ ok: boolean; body?: unknown; message?: string }> {
		let response: Response;
		try {
			response = await fetch('/api/memories', {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(data)
			});
		} catch {
			return { ok: false, message: 'MOONDAY could not reach the server.' };
		}

		if (!response.ok) {
			let message = 'The server rejected this change.';
			try {
				const payload = (await response.json()) as { error?: { message?: string } };
				if (payload?.error?.message) message = payload.error.message;
			} catch {
				// Keep the generic message when the body is not the usual error shape.
			}
			return { ok: false, message };
		}

		try {
			return { ok: true, body: await response.json() };
		} catch {
			return { ok: true };
		}
	}
}

export const memoryStore = new MemoryStore();

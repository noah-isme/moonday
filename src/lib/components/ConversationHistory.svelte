<script lang="ts">
	import { chatStore, type Conversation } from '$lib/stores/chat.svelte';
	import { Edit3, MessageCircle, Plus, Trash2, X } from 'lucide-svelte';
	import { conversationPreview, formatConversationDate } from '$lib/conversationPresentation';

	let {
		onSelect,
		onClose,
		showClose = false
	} = $props<{
		onSelect?: (id: string) => void;
		onClose?: () => void;
		showClose?: boolean;
	}>();

	let renameId = $state<string | null>(null);
	let renameValue = $state('');

	function handleSelect(id: string) {
		chatStore.selectConversation(id);
		onSelect?.(id);
	}

	async function startConversation() {
		const conversation = await chatStore.createNewConversation();
		if (conversation) onSelect?.(conversation.id);
	}

	function startRename(conversation: Conversation) {
		renameId = conversation.id;
		renameValue = conversation.title;
	}

	async function saveRename() {
		if (renameId && renameValue.trim()) {
			const renamed = await chatStore.updateConversationTitle(renameId, renameValue.trim());
			if (renamed) renameId = null;
		}
	}

	async function handleRenameKeyDown(event: KeyboardEvent) {
		if (event.key === 'Enter') await saveRename();
		if (event.key === 'Escape') renameId = null;
	}

	async function createConversation() {
		const conversation = await chatStore.createNewConversation();
		if (conversation) onSelect?.(conversation.id);
	}
</script>

<div
	class="flex h-full min-h-0 flex-col bg-[linear-gradient(180deg,color-mix(in_srgb,var(--color-surface-raised)_72%,transparent),color-mix(in_srgb,var(--color-deep-navy)_45%,transparent))] p-4"
>
	<div class="mb-4 flex items-center justify-between gap-3">
		<div>
			<p class="font-display text-sm font-semibold text-soft-white">Recent moments</p>
			<p class="mt-0.5 text-xs text-slate-gray">The thoughts we left open</p>
		</div>
		<div class="flex items-center gap-1">
			<button
				type="button"
				onclick={createConversation}
				class="icon-button h-11 w-11 text-cyan-glow md:h-9 md:w-9"
				title="Start a new conversation"
				aria-label="Start a new conversation"
			>
				<Plus size={18} aria-hidden="true" />
			</button>
			{#if showClose}
				<button
					type="button"
					onclick={onClose}
					class="icon-button h-11 w-11 text-slate-gray md:h-9 md:w-9"
					title="Close conversation history"
					aria-label="Close conversation history"
				>
					<X size={18} aria-hidden="true" />
				</button>
			{/if}
		</div>
	</div>

	<div class="flex-1 space-y-2 overflow-y-auto pr-1">
		{#each chatStore.conversations as conversation (conversation.id)}
			{@const isActive = chatStore.activeId === conversation.id}
			<article
				class="group relative rounded-2xl border p-3 transition-colors {isActive
					? 'border-cyan-glow/35 bg-cyan-glow/10 shadow-[inset_3px_0_0_var(--color-glow-cyan),0_0_22px_color-mix(in_srgb,var(--color-glow-cyan)_6%,transparent)]'
					: 'border-transparent bg-deep-navy/20 hover:border-cyan-glow/12 hover:bg-deep-navy/40'}"
				aria-current={isActive ? 'page' : undefined}
			>
				{#if renameId === conversation.id}
					<input
						type="text"
						bind:value={renameValue}
						onblur={saveRename}
						onkeydown={handleRenameKeyDown}
						aria-label="Conversation title"
						class="w-full rounded-lg border border-cyan-glow/40 bg-deep-navy px-2 py-1.5 text-sm text-soft-white"
					/>
				{:else}
					<button
						type="button"
						onclick={() => handleSelect(conversation.id)}
						class="block w-full pr-12 text-left"
						aria-label={`Open ${conversation.title}`}
					>
						<span class="line-clamp-2 text-sm font-semibold leading-5 text-pale-silver">
							{conversation.title}
						</span>
						<span class="mt-1 line-clamp-1 text-xs leading-5 text-slate-gray">
							{conversationPreview(conversation, chatStore.messages[conversation.id])}
						</span>
						<span class="mt-1.5 block text-xs font-medium text-slate-gray">
							{formatConversationDate(conversation.updatedAt)}
						</span>
					</button>

					<div
						class="absolute right-2 top-2 flex gap-0.5 rounded-lg bg-soft-dark-blue/90 p-0.5 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
					>
						<button
							type="button"
							onclick={() => startRename(conversation)}
							class="icon-button h-11 w-11 text-slate-gray md:h-7 md:w-7 hover:text-cyan-glow"
							title="Rename conversation"
							aria-label={`Rename ${conversation.title}`}
						>
							<Edit3 size={14} aria-hidden="true" />
						</button>
						{#if chatStore.conversations.length > 1}
							<button
								type="button"
								onclick={() => chatStore.deleteConversation(conversation.id)}
								class="icon-button h-11 w-11 text-slate-gray md:h-7 md:w-7 hover:text-soft-red"
								title="Delete conversation"
								aria-label={`Delete ${conversation.title}`}
							>
								<Trash2 size={14} aria-hidden="true" />
							</button>
						{/if}
					</div>
				{/if}
			</article>
		{:else}
			<div class="flex flex-col items-center py-10 text-center text-slate-gray">
				<MessageCircle size={24} class="mb-2" aria-hidden="true" />
				<p class="text-sm font-semibold text-pale-silver">No conversations yet</p>
				<p class="mt-1 max-w-[16rem] text-xs">
					When you start talking with MOONDAY, your conversations will gather here.
				</p>
				<p class="mt-1 max-w-[16rem] text-xs">
					Each conversation keeps its own thread. MOONDAY only suggests memories — you decide what
					it keeps.
				</p>
				<button
					type="button"
					class="primary-action mt-4 inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-sm font-bold md:min-h-9"
					onclick={startConversation}
				>
					Start a conversation
				</button>
			</div>
		{/each}
	</div>
</div>

<style>
	/* Declare Tailwind's layer order here too: in dev this sheet can be injected before
	   layout.css, and a first-seen `@layer components` would then rank below preflight. */
	@layer properties, theme, base, components, utilities;

	/* Layered so per-use size utilities (e.g. h-11 w-11 md:h-8 md:w-8) can override it. */
	@layer components {
		:global(.icon-button) {
			display: inline-flex;
			width: 2.25rem;
			height: 2.25rem;
			align-items: center;
			justify-content: center;
			border-radius: 0.75rem;
			transition:
				color 160ms ease,
				background-color 160ms ease;
		}

		:global(.icon-button:hover) {
			background: color-mix(in srgb, var(--color-soft-white) 6%, transparent);
		}
	}
</style>

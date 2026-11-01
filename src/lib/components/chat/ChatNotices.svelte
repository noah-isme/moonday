<script lang="ts">
	import { resolveRoute } from '$app/paths';
	import { chatStore } from '$lib/stores/chat.svelte';
	import { X } from 'lucide-svelte';

	let {
		onRetry,
		onSwitchProvider,
		onRetryWithoutWebSearch,
		onSavePendingMemory
	}: {
		onRetry: () => void;
		onSwitchProvider: () => void;
		onRetryWithoutWebSearch: () => void;
		onSavePendingMemory: (index: number) => void;
	} = $props();
</script>

{#if chatStore.error}
	<div
		role="alert"
		class="mb-3 flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-soft-red/10 border border-soft-red/20 text-xs text-soft-red"
	>
		<div class="min-w-0">
			<span>{chatStore.error}</span>
			<div class="mt-2 flex flex-wrap gap-2">
				<button type="button" onclick={onRetry} class="font-semibold hover:text-soft-white"
					>Retry</button
				>
				<button type="button" onclick={onSwitchProvider} class="font-semibold hover:text-soft-white"
					>Switch provider</button
				>
				{#if chatStore.isWebSearchEnabled}
					<button
						type="button"
						onclick={onRetryWithoutWebSearch}
						class="font-semibold hover:text-soft-white">Continue without web search</button
					>
				{/if}
			</div>
		</div>
		<button
			type="button"
			onclick={() => (chatStore.error = null)}
			aria-label="Dismiss chat error"
			class="icon-button shrink-0 text-soft-red hover:text-soft-white"
		>
			<X size={16} aria-hidden="true" />
		</button>
	</div>
{/if}

{#if chatStore.artifacts}
	<div
		class="mb-3 rounded-xl border border-cyan-glow/20 bg-cyan-glow/5 p-3 text-xs text-slate-gray"
	>
		<p class="font-semibold text-pale-silver">Conversation recap</p>
		<p class="mt-1 leading-relaxed">{chatStore.artifacts.summary}</p>
		{#if chatStore.artifacts.actionItems.length > 0}
			<p class="mt-3 font-semibold text-pale-silver">Possible next steps</p>
			<ul class="mt-1 list-disc space-y-1 pl-4">
				{#each chatStore.artifacts.actionItems as item (item)}<li>{item}</li>{/each}
			</ul>
		{/if}
	</div>
{/if}

{#if chatStore.usedMemories.length > 0}
	<div
		class="mb-3 rounded-xl border border-cyan-glow/15 bg-cyan-glow/5 px-3 py-2 text-xs text-slate-gray"
	>
		<div class="flex flex-wrap items-center gap-1.5">
			<span class="font-semibold text-pale-silver">What MOONDAY knows — used for this reply</span>
			{#each chatStore.usedMemories as memory (memory.id)}
				<span
					class="inline-flex items-center gap-1 rounded-full border border-cyan-glow/20 px-2 py-0.5 text-cyan-glow"
					title={memory.type}
				>
					<!-- The path is resolved; the rule cannot see through the appended query string. -->
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={resolveRoute('/memories') + '?focus=' + encodeURIComponent(memory.id)}
						class="hover:text-soft-white hover:underline"
					>
						{memory.title}<span class="sr-only"> (edit or forget)</span>
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
					<button
						type="button"
						onclick={() => chatStore.dismissUsedMemory(memory.id)}
						aria-label={`Dismiss ${memory.title}`}
						class="hover:text-soft-white"
					>
						<X size={12} aria-hidden="true" />
					</button>
				</span>
			{/each}
			<a
				href={resolveRoute('/memories')}
				class="ml-auto font-semibold text-pale-silver hover:text-cyan-glow">Edit memories</a
			>
		</div>
		<p class="mt-1.5">Memories are suggestions you approved. You can edit or forget any of them.</p>
	</div>
{/if}

{#if chatStore.pendingMemories.length > 0}
	<div
		class="mb-3 rounded-xl border border-violet-glow/20 bg-violet-glow/6 p-3 text-xs text-slate-gray"
	>
		<p class="font-semibold text-pale-silver">MOONDAY found context that may be useful later.</p>
		<p class="mt-1">Nothing is remembered unless you choose to save it.</p>
		<div class="mt-3 space-y-2">
			{#each chatStore.pendingMemories as memory, index (`${memory.title}-${index}`)}
				<div
					class="flex items-start justify-between gap-3 rounded-lg border border-slate-gray/10 bg-deep-navy/30 px-3 py-2"
				>
					<div class="min-w-0">
						<p class="font-semibold text-pale-silver">{memory.title}</p>
						<p class="mt-0.5 line-clamp-2">{memory.content}</p>
					</div>
					<div class="flex shrink-0 gap-2">
						<button
							type="button"
							onclick={() => onSavePendingMemory(index)}
							class="font-semibold text-cyan-glow hover:text-soft-white">Save</button
						>
						<button
							type="button"
							onclick={() => chatStore.dismissPendingMemory(index)}
							class="hover:text-pale-silver">Not now</button
						>
					</div>
				</div>
			{/each}
		</div>
	</div>
{/if}

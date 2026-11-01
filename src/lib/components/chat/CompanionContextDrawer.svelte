<script lang="ts">
	import { resolveRoute } from '$app/paths';
	import { chatStore, type Conversation } from '$lib/stores/chat.svelte';
	import { memoryStore } from '$lib/stores/memory.svelte';
	import ProviderSelector from '$lib/components/ProviderSelector.svelte';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import { X } from 'lucide-svelte';

	let {
		open = $bindable(false),
		activeConv,
		activeCompanionName,
		onClearChat
	}: {
		open?: boolean;
		activeConv: Conversation | null | undefined;
		activeCompanionName: string;
		onClearChat: () => void;
	} = $props();
</script>

{#if open}
	<div
		class="ambient-panel absolute inset-y-0 right-0 z-30 flex w-full animate-[slideIn_0.3s_ease-out] flex-col rounded-3xl p-6 shadow-2xl sm:w-80 sm:rounded-r-none sm:rounded-l-3xl"
	>
		<div
			class="flex justify-between items-center pb-4 border-b border-slate-gray/10 mb-6 select-none"
		>
			<h3 class="font-display font-bold text-soft-white text-md">Companion context</h3>
			<button
				type="button"
				onclick={() => (open = false)}
				class="icon-button h-11 w-11 text-slate-gray md:h-9 md:w-9"
				title="Close companion context"
				aria-label="Close companion context"
			>
				<X size={18} aria-hidden="true" />
			</button>
		</div>

		<!-- Drawer Scrollable Content -->
		<div class="flex-1 overflow-y-auto space-y-6 pr-1 select-none">
			<!-- Recalled Memories Panel -->
			<div class="space-y-3">
				<div
					class="flex items-center justify-between text-xs font-bold text-slate-gray uppercase tracking-wider"
				>
					<span>Saved Memories ({memoryStore.list.length})</span>
					<a
						href={resolveRoute('/memories')}
						class="text-xs text-cyan-glow hover:underline normal-case">Manage</a
					>
				</div>

				<div class="space-y-2 max-h-[220px] overflow-y-auto">
					{#each memoryStore.list as memory (memory.id)}
						<div
							class="p-3 bg-deep-navy/55 border border-slate-gray/5 rounded-xl text-xs space-y-1"
						>
							<div class="flex justify-between items-center">
								<span class="font-bold text-pale-silver truncate max-w-[120px]">{memory.title}</span
								>
								<span
									class="rounded bg-slate-gray/10 px-1 text-xs uppercase tracking-wide text-slate-gray"
								>
									{memory.type.replace('_', ' ')}
								</span>
							</div>
							<p class="text-xs leading-normal text-slate-gray">{memory.content}</p>
						</div>
					{:else}
						<div
							class="rounded-xl border border-dashed border-slate-gray/10 bg-deep-navy/35 p-3 py-6 text-center text-xs text-slate-gray"
						>
							No memories saved for review yet. When MOONDAY notices something worth keeping, it
							asks you first.
						</div>
					{/each}
				</div>
			</div>

			<!-- AI Settings (Provider & active character specs) -->
			<div class="space-y-4 pt-4 border-t border-slate-gray/10">
				<!-- Provider Selector -->
				<ProviderSelector />

				<!-- Response language: lives in the header on md+, here on mobile -->
				<div class="space-y-1 md:hidden">
					<label
						class="block text-xs font-semibold text-slate-gray uppercase tracking-wider"
						for="response-language-drawer">Response language</label
					>
					<select
						id="response-language-drawer"
						value={settingsStore.responseLanguage}
						onchange={(event) =>
							settingsStore.setResponseLanguage(
								(event.currentTarget as HTMLSelectElement).value as 'auto' | 'en' | 'id'
							)}
						class="select-dark min-h-11 w-full py-1 text-xs"
					>
						<option value="auto">Auto language</option>
						<option value="en">English</option>
						<option value="id">Bahasa Indonesia</option>
					</select>
				</div>

				<!-- Quick companion info -->
				<div class="space-y-1">
					<p class="block text-xs font-semibold text-slate-gray uppercase tracking-wider">
						Active companion
					</p>
					<div
						class="p-3 bg-deep-navy/55 border border-slate-gray/5 rounded-xl flex items-center justify-between"
					>
						<span class="text-xs font-bold text-pale-silver">{activeCompanionName}</span>
						<a href={resolveRoute('/settings')} class="text-xs text-cyan-glow hover:underline"
							>Change</a
						>
					</div>
				</div>

				<!-- Per-conversation memory switch -->
				<div
					class="flex items-center justify-between p-3 bg-deep-navy/55 border border-slate-gray/5 rounded-xl"
				>
					<div class="flex flex-col">
						<span class="text-xs font-semibold text-pale-silver"
							>Suggest memories from this chat</span
						>
						<span class="text-xs text-slate-gray"
							>{activeConv?.memoryExtractionEnabled === false
								? 'Off: nothing from this chat is suggested'
								: 'Suggest memories for your review'}</span
						>
					</div>
					<button
						onclick={() =>
							activeConv &&
							chatStore.setConversationMemoryExtraction(
								activeConv.id,
								activeConv.memoryExtractionEnabled === false
							)}
						aria-label="Toggle memories for this conversation"
						aria-pressed={activeConv?.memoryExtractionEnabled !== false}
						disabled={!activeConv}
						class="w-9 h-5 rounded-full p-0.5 transition-colors duration-300 cursor-pointer disabled:cursor-not-allowed {activeConv?.memoryExtractionEnabled !==
						false
							? 'bg-cyan-glow'
							: 'bg-slate-gray/30'}"
					>
						<div
							class="h-4 w-4 rounded-full border border-cyan-glow/35 bg-deep-navy transition-transform duration-300"
							class:translate-x-4={activeConv?.memoryExtractionEnabled !== false}
						></div>
					</button>
				</div>
			</div>
		</div>

		<!-- Drawer Footer Action -->
		<div class="pt-4 border-t border-slate-gray/10 mt-4 select-none">
			<button
				onclick={onClearChat}
				class="w-full py-2 px-3 border border-soft-red/20 text-soft-red/80 hover:bg-soft-red/10 rounded-xl text-xs font-semibold transition-all duration-300 cursor-pointer"
			>
				Clear Chat History
			</button>
		</div>
	</div>
{/if}

<style>
	@keyframes slideIn {
		from {
			transform: translateX(100%);
		}
		to {
			transform: translateX(0);
		}
	}
</style>

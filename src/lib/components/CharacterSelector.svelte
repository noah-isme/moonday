<script lang="ts">
	import { characterStore, CHARACTERS } from '$lib/stores/character.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { Check } from 'lucide-svelte';

	let { onSelect } = $props<{
		onSelect?: (id: string) => void;
	}>();

	function handleSelect(id: string) {
		const changed = characterStore.activeId !== id;
		characterStore.selectCharacter(id);
		if (changed) uiStore.setNotice(`${characterStore.activeCharacter.name} is now your companion.`);
		if (onSelect) {
			onSelect(id);
		}
	}

	// Helper to generate visual dots for levels
	function renderDots(val: number) {
		return '●'.repeat(val) + '○'.repeat(Math.max(0, 5 - val));
	}
</script>

<div class="space-y-4">
	<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
		{#each CHARACTERS as character (character.id)}
			{@const selected = characterStore.activeId === character.id}
			<button
				type="button"
				onclick={() => handleSelect(character.id)}
				aria-pressed={selected}
				class="relative flex w-full cursor-pointer flex-col rounded-2xl border p-5 text-left transition-all duration-300 select-none {selected
					? 'border-moon-amber/70 bg-moon-amber/8 ring-2 ring-moon-amber/40'
					: 'border-slate-gray/10 bg-soft-dark-blue/80 hover:bg-soft-dark-blue'}"
			>
				<!-- Title & Selection Check -->
				<div class="flex items-center justify-between w-full mb-2">
					<h3 class="flex items-center gap-2 font-bold text-soft-white">
						<span>{character.name}</span>
						{#if selected}
							<span
								class="inline-flex items-center gap-1 rounded-full bg-moon-amber px-2 py-0.5 text-xs font-bold text-deep-navy"
							>
								<Check size={12} strokeWidth={3} aria-hidden="true" />
								<span>Selected</span>
							</span>
						{/if}
					</h3>
					<span
						class="text-xs uppercase font-semibold tracking-wider text-slate-gray bg-deep-navy/50 px-2 py-0.5 rounded border border-slate-gray/10"
					>
						{character.tone}
					</span>
				</div>

				<!-- Description -->
				<p class="text-sm text-pale-silver leading-relaxed mb-4 flex-1">
					{character.description}
				</p>

				<!-- Traits Metrics Panel -->
				<div
					class="w-full space-y-1.5 pt-3 border-t border-slate-gray/10 text-xs text-slate-gray select-none"
				>
					<div class="flex justify-between items-center">
						<span>Emotional Warmth</span>
						<span class="text-yellow-200" aria-hidden="true"
							>{renderDots(character.emotionalWarmth)}</span
						>
						<span class="sr-only">{character.emotionalWarmth} of 5</span>
					</div>
					<div class="flex justify-between items-center">
						<span>Humor Level</span>
						<span class="text-cyan-400" aria-hidden="true">{renderDots(character.humorLevel)}</span>
						<span class="sr-only">{character.humorLevel} of 5</span>
					</div>
					<div class="flex justify-between items-center">
						<span>Sarcasm Level</span>
						<span class="text-soft-red" aria-hidden="true"
							>{renderDots(character.sarcasmLevel)}</span
						>
						<span class="sr-only">{character.sarcasmLevel} of 5</span>
					</div>
					<div class="flex justify-between items-center">
						<span>Moral Directness</span>
						<span class="text-violet-glow" aria-hidden="true"
							>{renderDots(character.moralDirectness)}</span
						>
						<span class="sr-only">{character.moralDirectness} of 5</span>
					</div>
				</div>
			</button>
		{/each}
	</div>
</div>

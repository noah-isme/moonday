<script lang="ts">
	import MoodIcon from './MoodIcon.svelte';
	import { supportCardCopy, type SupportCategory, type SupportLanguage } from '$lib/safety/copy';

	let {
		category,
		language,
		emergencyNumber = null
	} = $props<{
		category: SupportCategory;
		language: SupportLanguage;
		emergencyNumber?: string | null;
	}>();

	let copy = $derived(supportCardCopy(category, language, emergencyNumber));
</script>

<div
	role="note"
	aria-label="Support options"
	lang={language}
	class="mt-2 w-full rounded-2xl border border-calm-green/30 bg-calm-green/8 px-4 py-3 text-sm text-soft-white"
>
	<div class="flex items-start gap-2.5">
		<span class="mt-0.5 shrink-0 text-calm-green">
			<MoodIcon name="calm" size={18} />
		</span>
		<div class="flex min-w-0 flex-col gap-2">
			<p class="font-semibold text-soft-white">{copy.title}</p>
			<p class="text-pale-silver">{copy.lead}</p>
			<ul class="flex list-disc flex-col gap-1 pl-4 text-pale-silver">
				{#each copy.steps as step (step)}
					<li>{step}</li>
				{/each}
			</ul>
			<p class="text-xs text-slate-gray">{copy.footer}</p>
		</div>
	</div>
</div>

<script lang="ts">
	import { resolveRoute } from '$app/paths';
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
			{#if copy.links.length > 0}
				<ul class="flex flex-col gap-1 text-pale-silver">
					{#each copy.links as link (link.href)}
						<li>
							{#if link.href.startsWith('/')}
								<a class="underline underline-offset-2" href={resolveRoute('/settings#safety')}
									>{link.label}</a
								>
							{:else}
								<!-- eslint-disable svelte/no-navigation-without-resolve -- external helpline directory, opens in a new tab -->
								<a
									class="underline underline-offset-2"
									href={link.href}
									target="_blank"
									rel="noopener noreferrer">{link.label}</a
								>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
			<p class="text-xs text-slate-gray">{copy.footer}</p>
		</div>
	</div>
</div>

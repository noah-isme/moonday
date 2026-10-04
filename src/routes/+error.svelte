<script lang="ts">
	import { page } from '$app/state';
	import { invalidateAll } from '$app/navigation';
	import { resolveRoute } from '$app/paths';
	import AvatarMoonStatic from '$lib/components/AvatarMoonStatic.svelte';
	import { Home, RefreshCw } from 'lucide-svelte';

	let retrying = $state(false);

	const copy = $derived.by(() => {
		if (page.status === 404) {
			return {
				eyebrow: 'Nothing here',
				title: 'That page has drifted off',
				body: 'The link may be old, or this corner of MOONDAY may have moved.'
			};
		}
		if (page.status >= 500) {
			return {
				eyebrow: 'Something stalled',
				title: 'MOONDAY could not load this',
				body: 'Something on my side did not respond. This is usually temporary, and trying again often works.'
			};
		}
		return {
			eyebrow: 'Unexpected turn',
			title: 'This did not go as planned',
			body: 'Something went wrong on the way to this page.'
		};
	});

	async function retry() {
		retrying = true;
		try {
			await invalidateAll();
		} finally {
			retrying = false;
		}
	}
</script>

<div class="flex min-h-0 flex-1 flex-col items-center justify-center px-4 py-10 text-center">
	<div class="ambient-panel w-full max-w-md rounded-[2rem] p-8">
		<div class="mx-auto mb-5 h-20 w-20">
			<AvatarMoonStatic />
		</div>

		<span class="eyebrow">{copy.eyebrow}</span>
		<h1 class="font-display mt-2 text-2xl font-bold text-soft-white">{copy.title}</h1>
		<p class="mt-3 text-sm leading-relaxed text-slate-gray">{copy.body}</p>

		<div class="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
			<button
				type="button"
				onclick={retry}
				disabled={retrying}
				class="primary-action inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-300 active:scale-[0.98] disabled:cursor-default disabled:opacity-60"
			>
				<RefreshCw size={16} class={retrying ? 'animate-spin' : ''} aria-hidden="true" />
				{retrying ? 'Trying again…' : 'Try again'}
			</button>

			<a
				href={resolveRoute('/')}
				class="inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-glow/15 px-4 py-2.5 text-sm font-semibold text-pale-silver transition-all duration-300 hover:bg-soft-white/5 hover:text-soft-white active:scale-[0.98]"
			>
				<Home size={16} aria-hidden="true" />
				Back to Home
			</a>
		</div>

		<p class="mt-6 text-xs text-slate-gray/70">
			{page.error?.message ? `${page.status} · ${page.error.message}` : page.status}
		</p>
	</div>
</div>

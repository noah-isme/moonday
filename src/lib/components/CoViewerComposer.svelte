<script lang="ts">
	import { CO_VIEWER_MODE_DETAILS, type CoViewerMode } from '$lib/types/co-viewer';
	import {
		CO_VIEWER_MAX_CONTENT_LENGTH,
		type CoViewerSubmission
	} from '$lib/chat/co-viewer-payload';
	import {
		CONTEXT_IMAGE_TYPES,
		MAX_CONTEXT_IMAGES,
		createContextAttachments
	} from '$lib/chat/context-attachments.svelte';
	import { SHARED_CONTEXT_NOTE, linkHost, linkLabel } from '$lib/chat/shared-context';
	import { Image as ImageIcon, Link as LinkIcon, X } from 'lucide-svelte';

	let { onSubmit, onClose } = $props<{
		/**
		 * Send the submission. The composer stays mounted (attachments intact) until
		 * the parent closes it, so a rejected send can be fixed and resent.
		 */
		onSubmit: (submission: CoViewerSubmission) => Promise<void> | void;
		onClose: () => void;
	}>();

	const attachments = createContextAttachments({ allowVideo: false });
	let content = $state('');
	let mode = $state<CoViewerMode>('read_the_room');
	let linkOpen = $state(false);
	let url = $state('');
	let submitting = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);

	const canSubmit = $derived(
		!submitting && !attachments.isPreviewing && (Boolean(content.trim()) || attachments.hasAny)
	);
	const imagesFull = $derived(attachments.images.length >= MAX_CONTEXT_IMAGES);

	async function addLink() {
		if (await attachments.fetchPreview(url)) {
			url = '';
			linkOpen = false;
		}
	}

	async function submit() {
		if (!canSubmit) return;
		submitting = true;
		try {
			await onSubmit({
				content: content.trim(),
				mode,
				images: attachments.images,
				urlContext: attachments.preview
			});
		} finally {
			submitting = false;
		}
	}
</script>

<div
	class="mb-3 rounded-2xl border border-violet-glow/25 bg-violet-glow/5 p-4"
	aria-label="Bring something you saw"
>
	<div class="flex items-start justify-between gap-3">
		<div>
			<h2 class="text-sm font-semibold text-pale-silver">Bring something you saw</h2>
			<p class="mt-1 text-xs text-slate-gray">
				Paste a post, caption, comment, or URL. It stays in this conversation and is not saved as a
				memory automatically.
			</p>
		</div>
		<button
			type="button"
			onclick={onClose}
			class="rounded-lg px-2 py-1 text-xs text-slate-gray hover:text-pale-silver">Close</button
		>
	</div>

	<textarea
		bind:value={content}
		rows="4"
		maxlength={CO_VIEWER_MAX_CONTENT_LENGTH}
		placeholder="Paste text or a link here…"
		aria-label="What you saw"
		class="mt-3 w-full resize-y rounded-xl border border-slate-gray/15 bg-deep-navy/70 p-3 text-sm text-soft-white placeholder:text-slate-gray focus:border-violet-glow/60"
	></textarea>

	<div class="mt-2 flex flex-wrap gap-2">
		<button
			type="button"
			onclick={() => (linkOpen = !linkOpen)}
			aria-expanded={linkOpen}
			aria-controls="co-viewer-link"
			class="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-gray/15 px-3 py-1.5 text-xs text-pale-silver hover:border-violet-glow/50 md:min-h-9"
		>
			<LinkIcon size={14} aria-hidden="true" />
			{attachments.preview ? 'Replace link' : 'Add a link'}
		</button>
		<input
			bind:this={fileInput}
			type="file"
			accept={CONTEXT_IMAGE_TYPES.join(',')}
			multiple
			class="hidden"
			onchange={attachments.handleFileInput}
		/>
		<button
			type="button"
			onclick={() => fileInput?.click()}
			disabled={imagesFull}
			class="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-gray/15 px-3 py-1.5 text-xs text-pale-silver hover:border-violet-glow/50 disabled:opacity-45 md:min-h-9"
		>
			<ImageIcon size={14} aria-hidden="true" />
			Add a screenshot
		</button>
		<span class="self-center text-xs text-slate-gray">Screenshots: 3 MB each, max 2</span>
	</div>

	{#if linkOpen}
		<div id="co-viewer-link" class="mt-2 flex gap-2">
			<input
				bind:value={url}
				type="url"
				aria-label="Link to preview"
				placeholder="https://example.com/post"
				onkeydown={(event) => {
					if (event.key === 'Enter' && !event.isComposing) {
						event.preventDefault();
						void addLink();
					}
				}}
				class="min-w-0 flex-1 rounded-xl border border-slate-gray/15 bg-deep-navy/70 px-3 py-2 text-xs text-soft-white focus:border-violet-glow/50"
			/>
			<button
				type="button"
				onclick={addLink}
				disabled={!url.trim() || attachments.isPreviewing}
				class="rounded-xl border border-violet-glow/35 px-3 py-2 text-xs text-pale-silver disabled:opacity-45"
				>{attachments.isPreviewing ? 'Fetching…' : 'Add preview'}</button
			>
		</div>
		<p class="mt-1.5 text-xs text-slate-gray">
			Fetching sends this URL to MOONDAY’s preview service. Only public http(s) links are allowed.
		</p>
	{/if}

	{#if attachments.hasAny}
		<div class="mt-3 rounded-xl border border-slate-gray/10 bg-deep-navy/45 p-2.5">
			<ul class="flex flex-wrap gap-2" aria-label="Shared context">
				{#if attachments.preview}
					{@const label = linkLabel(attachments.preview)}
					<li
						class="flex max-w-full items-center gap-1.5 rounded-lg border border-slate-gray/15 bg-deep-navy/60 py-1 pl-2 pr-1 text-xs text-pale-silver"
					>
						<LinkIcon size={13} class="shrink-0 text-slate-gray" aria-hidden="true" />
						<span class="min-w-0 truncate">
							<span class="font-semibold">{label}</span>
							<span class="text-slate-gray"> · {linkHost(attachments.preview.url)}</span>
						</span>
						<button
							type="button"
							onclick={attachments.removePreview}
							aria-label="Remove {label}"
							class="icon-button h-11 w-11 shrink-0 text-slate-gray md:h-7 md:w-7"
						>
							<X size={13} aria-hidden="true" />
						</button>
					</li>
				{/if}
				{#each attachments.images as image (image.id)}
					<li
						class="flex max-w-full items-center gap-1.5 rounded-lg border border-slate-gray/15 bg-deep-navy/60 py-1 pl-1 pr-1 text-xs text-pale-silver"
					>
						<img
							src={image.dataUrl}
							alt="Screenshot: {image.name}"
							class="h-8 w-8 shrink-0 rounded object-cover"
						/>
						<span class="min-w-0 truncate">{image.name}</span>
						<button
							type="button"
							onclick={() => attachments.removeImage(image.id)}
							aria-label="Remove {image.name}"
							class="icon-button h-11 w-11 shrink-0 text-slate-gray md:h-7 md:w-7"
						>
							<X size={13} aria-hidden="true" />
						</button>
					</li>
				{/each}
			</ul>
			<div class="mt-2 flex flex-wrap items-center justify-between gap-2">
				<p class="text-xs text-slate-gray">{SHARED_CONTEXT_NOTE}.</p>
				<button
					type="button"
					onclick={attachments.clear}
					class="min-h-11 rounded-lg px-2 text-xs text-slate-gray hover:text-pale-silver md:min-h-8"
					>Clear shared context</button
				>
			</div>
		</div>
	{/if}

	{#if attachments.error}
		<p class="mt-2 text-xs text-soft-red" role="alert">{attachments.error}</p>
	{/if}

	<div class="mt-3 flex flex-wrap gap-2">
		{#each Object.entries(CO_VIEWER_MODE_DETAILS) as [key, detail] (key)}
			<button
				type="button"
				onclick={() => (mode = key as CoViewerMode)}
				aria-pressed={mode === key}
				class="rounded-lg border px-2.5 py-1.5 text-xs transition-colors {mode === key
					? 'border-violet-glow/60 bg-violet-glow/15 text-pale-silver'
					: 'border-slate-gray/15 text-slate-gray hover:border-slate-gray/35 hover:text-pale-silver'}"
				title={detail.description}>{detail.label}</button
			>
		{/each}
	</div>
	<p class="mt-2 text-xs text-slate-gray">{CO_VIEWER_MODE_DETAILS[mode].description}</p>
	<div class="mt-3 flex justify-end gap-2">
		<button
			type="button"
			onclick={onClose}
			class="rounded-lg px-3 py-2 text-xs text-slate-gray hover:text-pale-silver">Cancel</button
		>
		<button
			type="button"
			onclick={submit}
			disabled={!canSubmit}
			class="rounded-lg bg-violet-glow px-3 py-2 text-xs font-semibold text-deep-navy disabled:opacity-45"
			>{submitting ? 'Sending…' : 'Ask MOONDAY'}</button
		>
	</div>
</div>

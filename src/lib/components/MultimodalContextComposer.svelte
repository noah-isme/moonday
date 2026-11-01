<script lang="ts">
	import { createContextAttachments } from '$lib/chat/context-attachments.svelte';
	import type { ImageAttachment, UrlContext, VideoAttachment } from '$lib/types/multimodal';

	let { onReady, onClose } = $props<{
		onReady: (context: {
			images: ImageAttachment[];
			videos: VideoAttachment[];
			urlContext?: UrlContext;
		}) => void;
		onClose: () => void;
	}>();

	const attachments = createContextAttachments();
	let url = $state('');
	let fileInput = $state<HTMLInputElement | null>(null);
</script>

<div class="mb-3 rounded-2xl border border-cyan-glow/25 bg-cyan-glow/5 p-4">
	<div class="flex items-start justify-between gap-3">
		<div>
			<h2 class="text-sm font-semibold text-pale-silver">Add visual or link context</h2>
			<p class="mt-1 text-xs text-slate-gray">
				Images, videos, and previews are sent only for your next response. They are not saved by
				MOONDAY, remembered, or included in future chat context.
			</p>
		</div>
		<button
			type="button"
			onclick={onClose}
			class="rounded-lg px-2 py-1 text-xs text-slate-gray hover:text-pale-silver">Close</button
		>
	</div>

	<div class="mt-3 flex flex-wrap gap-2">
		<input
			bind:this={fileInput}
			type="file"
			accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
			multiple
			class="hidden"
			onchange={attachments.handleFileInput}
		/>
		<button
			type="button"
			onclick={() => fileInput?.click()}
			class="rounded-lg border border-slate-gray/15 px-3 py-2 text-xs text-pale-silver hover:border-cyan-glow/50"
			>Add image or video</button
		>
		<span class="self-center text-xs text-slate-gray"
			>Images: 3 MB, max 2 · Video: 6 MB, max 1 · cannot mix</span
		>
	</div>
	{#if attachments.images.length}
		<div class="mt-3 flex flex-wrap gap-2">
			{#each attachments.images as image (image.id)}
				<div
					class="relative overflow-hidden rounded-xl border border-slate-gray/15 bg-deep-navy/60"
				>
					<img
						src={image.dataUrl}
						alt="Selected context: {image.name}"
						class="h-20 w-20 object-cover"
					/>
					<button
						type="button"
						onclick={() => attachments.removeImage(image.id)}
						aria-label="Remove {image.name}"
						class="absolute right-1 top-1 rounded bg-deep-navy/80 px-1.5 py-0.5 text-xs text-soft-white"
						>Remove</button
					>
				</div>
			{/each}
		</div>
	{/if}
	{#if attachments.videos.length}
		<div class="mt-3">
			{#each attachments.videos as video (video.id)}
				<div
					class="relative max-w-xs overflow-hidden rounded-xl border border-slate-gray/15 bg-deep-navy/60"
				>
					<video src={video.dataUrl} controls class="aspect-video w-full object-cover">
						<track kind="captions" />
					</video>
					<div class="flex items-center justify-between gap-2 px-2 py-1.5">
						<span class="truncate text-xs text-slate-gray">{video.name}</span>
						<button
							type="button"
							onclick={() => attachments.removeVideo(video.id)}
							aria-label="Remove {video.name}"
							class="text-xs text-soft-white">Remove</button
						>
					</div>
				</div>
			{/each}
		</div>
	{/if}

	<div class="mt-4 border-t border-slate-gray/10 pt-3">
		<label class="text-xs font-semibold text-pale-silver" for="context-url">Link preview</label>
		<div class="mt-1.5 flex gap-2">
			<input
				id="context-url"
				bind:value={url}
				placeholder="https://example.com/post"
				class="min-w-0 flex-1 rounded-xl border border-slate-gray/15 bg-deep-navy/70 px-3 py-2 text-xs text-soft-white focus:border-cyan-glow/50"
			/>
			<button
				type="button"
				onclick={() => attachments.fetchPreview(url)}
				disabled={!url.trim() || attachments.isPreviewing}
				class="rounded-xl border border-cyan-glow/35 px-3 py-2 text-xs text-cyan-glow disabled:opacity-45"
				>{attachments.isPreviewing ? 'Fetching…' : 'Fetch preview'}</button
			>
		</div>
		<p class="mt-1.5 text-xs text-slate-gray">
			Fetching sends this URL to MOONDAY’s preview service. Only public http(s) links are allowed.
		</p>
		{#if attachments.preview}
			<div class="mt-2 rounded-xl border border-slate-gray/10 bg-deep-navy/45 p-3">
				<div class="flex items-start justify-between gap-2">
					<p class="text-xs font-semibold text-pale-silver">{attachments.preview.title}</p>
					<button
						type="button"
						onclick={attachments.removePreview}
						aria-label="Remove link preview"
						class="text-xs text-slate-gray hover:text-pale-silver">Remove</button
					>
				</div>
				<p class="mt-1 line-clamp-3 text-xs text-slate-gray">{attachments.preview.content}</p>
			</div>
		{/if}
	</div>
	{#if attachments.error}<p class="mt-2 text-xs text-soft-red">{attachments.error}</p>{/if}
	<div class="mt-4 flex justify-end gap-2">
		<button type="button" onclick={onClose} class="rounded-lg px-3 py-2 text-xs text-slate-gray"
			>Cancel</button
		><button
			type="button"
			onclick={() =>
				onReady({
					images: attachments.images,
					videos: attachments.videos,
					urlContext: attachments.preview || undefined
				})}
			disabled={!attachments.hasAny}
			class="rounded-lg bg-cyan-glow px-3 py-2 text-xs font-semibold text-deep-navy disabled:opacity-45"
			>Use for next response</button
		>
	</div>
</div>

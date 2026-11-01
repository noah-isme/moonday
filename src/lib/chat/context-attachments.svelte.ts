import type { ImageAttachment, UrlContext, VideoAttachment } from '$lib/types/multimodal';

// Limits mirror the `/api/chat` request schema (images ≤ 2, video ≤ 1) with
// headroom for base64 growth under its `dataUrl` caps.
export const CONTEXT_IMAGE_TYPES: readonly ImageAttachment['mediaType'][] = [
	'image/jpeg',
	'image/png',
	'image/webp',
	'image/gif'
];
export const CONTEXT_VIDEO_TYPES: readonly VideoAttachment['mediaType'][] = [
	'video/mp4',
	'video/webm',
	'video/quicktime'
];
export const MAX_CONTEXT_IMAGES = 2;
export const MAX_CONTEXT_IMAGE_BYTES = 3 * 1024 * 1024;
export const MAX_CONTEXT_VIDEO_BYTES = 6 * 1024 * 1024;

function isImageType(type: string): type is ImageAttachment['mediaType'] {
	return (CONTEXT_IMAGE_TYPES as readonly string[]).includes(type);
}

function isVideoType(type: string): type is VideoAttachment['mediaType'] {
	return (CONTEXT_VIDEO_TYPES as readonly string[]).includes(type);
}

interface ContextAttachmentOptions {
	/** Accept video files (one at a time; replaces any images). Default true. */
	allowVideo?: boolean;
}

/**
 * Transient image / video / link-preview context for the next chat reply.
 * Nothing here is persisted; the state lives as long as the composer that
 * created it. Uses `$state`, so call it during component initialisation.
 */
export function createContextAttachments({ allowVideo = true }: ContextAttachmentOptions = {}) {
	let images = $state<ImageAttachment[]>([]);
	let videos = $state<VideoAttachment[]>([]);
	let preview = $state<UrlContext | null>(null);
	let error = $state<string | null>(null);
	let isPreviewing = $state(false);

	function addFile(file: File) {
		const image = isImageType(file.type);
		const video = allowVideo && isVideoType(file.type);
		if (!image && !video) {
			error = allowVideo
				? 'Choose a PNG, JPEG, WebP, GIF, MP4, WebM, or MOV file.'
				: 'Choose a PNG, JPEG, WebP, or GIF image.';
			return;
		}
		if (image && file.size > MAX_CONTEXT_IMAGE_BYTES) {
			error = 'Images must be 3 MB or smaller.';
			return;
		}
		if (video && file.size > MAX_CONTEXT_VIDEO_BYTES) {
			error = 'Videos must be 6 MB or smaller.';
			return;
		}
		const reader = new FileReader();
		reader.onload = () => {
			if (image) {
				videos = [];
				images = [
					...images,
					{
						id: crypto.randomUUID(),
						name: file.name,
						mediaType: file.type as ImageAttachment['mediaType'],
						dataUrl: String(reader.result)
					}
				].slice(0, MAX_CONTEXT_IMAGES);
			} else {
				images = [];
				videos = [
					{
						id: crypto.randomUUID(),
						name: file.name,
						mediaType: file.type as VideoAttachment['mediaType'],
						dataUrl: String(reader.result)
					}
				];
			}
			error = null;
		};
		reader.readAsDataURL(file);
	}

	/** `onchange` handler for a file input; resets the input so the same file can be re-picked. */
	function handleFileInput(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		for (const file of Array.from(input.files || [])) addFile(file);
		input.value = '';
	}

	async function fetchPreview(url: string): Promise<boolean> {
		if (!url.trim()) return false;
		isPreviewing = true;
		error = null;
		try {
			const response = await fetch('/api/context-preview', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ url, confirmed: true })
			});
			const data = await response.json();
			if (!response.ok) throw new Error(data.error?.message || 'Preview unavailable.');
			preview = data.preview;
			return true;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Preview unavailable.';
			return false;
		} finally {
			isPreviewing = false;
		}
	}

	return {
		get images() {
			return images;
		},
		get videos() {
			return videos;
		},
		get preview() {
			return preview;
		},
		get error() {
			return error;
		},
		get isPreviewing() {
			return isPreviewing;
		},
		get hasAny() {
			return images.length > 0 || videos.length > 0 || preview !== null;
		},
		addFile,
		handleFileInput,
		fetchPreview,
		removeImage(id: string) {
			images = images.filter((image) => image.id !== id);
		},
		removeVideo(id: string) {
			videos = videos.filter((video) => video.id !== id);
		},
		removePreview() {
			preview = null;
		},
		clear() {
			images = [];
			videos = [];
			preview = null;
			error = null;
		}
	};
}

export type ContextAttachments = ReturnType<typeof createContextAttachments>;

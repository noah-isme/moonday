import type { ImageAttachment, UrlContext, VideoAttachment } from '$lib/types/multimodal';

/** One transient attachment shown on the sent user bubble (session-only, never persisted). */
export interface SharedContextItem {
	kind: 'image' | 'video' | 'link';
	label: string;
}

export const SHARED_CONTEXT_NOTE = 'Shared for this reply only — not saved as a memory';

/** Hostname of a URL, or the raw string when it does not parse. */
export function linkHost(url: string): string {
	try {
		return new URL(url).hostname.replace(/^www\./, '');
	} catch {
		return url;
	}
}

/** Chip label for a link preview: its title, else its host. */
export function linkLabel(context: UrlContext): string {
	return context.title.trim() || linkHost(context.url);
}

/** Describe the attachments sent with one message, in display order (images, video, link). */
export function sharedContextFor(attachments: {
	images?: Pick<ImageAttachment, 'name'>[];
	videos?: Pick<VideoAttachment, 'name'>[];
	urlContext?: UrlContext;
}): SharedContextItem[] {
	return [
		...(attachments.images ?? []).map((image) => ({ kind: 'image' as const, label: image.name })),
		...(attachments.videos ?? []).map((video) => ({ kind: 'video' as const, label: video.name })),
		...(attachments.urlContext
			? [{ kind: 'link' as const, label: linkLabel(attachments.urlContext) }]
			: [])
	];
}

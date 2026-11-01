import { CO_VIEWER_MODES, type CoViewerMode } from '$lib/types/co-viewer';
import type { ImageAttachment, UrlContext } from '$lib/types/multimodal';

export interface CoViewerSubmission {
	content: string;
	mode: CoViewerMode;
	images: ImageAttachment[];
	urlContext?: UrlContext | null;
}

export interface CoViewerPayload {
	message: string;
	options: {
		doNotRemember: true;
		coViewerMode: CoViewerMode;
		images?: ImageAttachment[];
		urlContext?: UrlContext;
	};
}

/** Mirrors the `message` max length in the `/api/chat` request schema. */
export const MAX_CHAT_MESSAGE_LENGTH = 5000;

function textPrefix(mode: CoViewerMode): string {
	return `I brought something I saw online. Please ${mode.replaceAll('_', ' ')} on it:\n\n`;
}

/**
 * The longest pasted text that still fits the chat message limit once the
 * longest mode prefix is added.
 */
export const CO_VIEWER_MAX_CONTENT_LENGTH =
	MAX_CHAT_MESSAGE_LENGTH - Math.max(...CO_VIEWER_MODES.map((mode) => textPrefix(mode).length));

function attachmentPhrase(imageCount: number, hasLink: boolean): string {
	const parts: string[] = [];
	if (imageCount === 1) parts.push('a screenshot');
	if (imageCount > 1) parts.push(`${imageCount} screenshots`);
	if (hasLink) parts.push('a link');
	return parts.join(' and ');
}

/**
 * Build the `chatStore.sendMessage` arguments for "Bring something you saw".
 * Pure: attachments the user removed are simply absent from the submission, so
 * they are omitted from the request. Returns null when there is nothing to send.
 */
export function buildCoViewerPayload({
	content,
	mode,
	images,
	urlContext
}: CoViewerSubmission): CoViewerPayload | null {
	const text = content.trim().slice(0, CO_VIEWER_MAX_CONTENT_LENGTH);
	const hasLink = Boolean(urlContext);
	if (!text && !images.length && !hasLink) return null;

	const modeLabel = mode.replaceAll('_', ' ');
	const shared = attachmentPhrase(images.length, hasLink);
	const message = text
		? `${textPrefix(mode)}${text}`
		: `I brought something I saw online (${shared}). Please ${modeLabel} on it.`;

	return {
		message,
		options: {
			doNotRemember: true,
			coViewerMode: mode,
			...(images.length ? { images } : {}),
			...(urlContext ? { urlContext } : {})
		}
	};
}

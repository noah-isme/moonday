import type { ChatMessage } from '$lib/stores/chat.svelte';

/** Strip common markdown so a screen reader does not read the syntax aloud. */
function stripMarkdown(text: string): string {
	return text
		.replace(/```[\s\S]*?```/g, ' ')
		.replace(/`([^`]*)`/g, '$1')
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
		.replace(/(\*\*|__|\*|_|~~)/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

/** Short screen-reader text for a finished reply: "<name> said: <plain text…>". */
export function replyAnnouncement(name: string, content: string, max = 280): string {
	let text = stripMarkdown(content);
	if (text.length > max) {
		const cut = text.slice(0, max);
		const space = cut.lastIndexOf(' ');
		text = `${(space > 0 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, '')}…`;
	}
	return `${name} said: ${text}`;
}

/**
 * Announce only when a stream just finished (streaming fell to false) and the
 * last message is a non-empty assistant reply that was not interrupted.
 */
export function shouldAnnounce(
	wasStreaming: boolean,
	isStreaming: boolean,
	last: Pick<ChatMessage, 'role' | 'content' | 'interrupted'> | undefined
): boolean {
	return (
		wasStreaming &&
		!isStreaming &&
		last?.role === 'assistant' &&
		last.content.trim().length > 0 &&
		!last.interrupted
	);
}

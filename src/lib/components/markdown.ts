import { marked } from 'marked';

const escapeHtml = (value: string) =>
	value.replace(
		/[&<>"']/g,
		(character) =>
			({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ??
			character
	);

function safeUrl(rawUrl: string | null | undefined) {
	const value = rawUrl?.trim() ?? '';
	if (/^(?:https?:|mailto:|tel:)/i.test(value)) return value;
	if (/^(?:\/(?!\/)|\.{1,2}\/|#)/.test(value)) return value;
	return null;
}

const renderer = new marked.Renderer();

// Assistant responses are untrusted model output. Keep Markdown formatting,
// but render raw HTML and unsafe links as text instead of executable markup.
renderer.html = ({ text }) => escapeHtml(text);
renderer.link = function ({ href, title, tokens }) {
	const label = this.parser.parseInline(tokens);
	const url = safeUrl(href);
	if (!url) return label;
	const titleAttribute = title ? ` title="${escapeHtml(title)}"` : '';
	return `<a href="${escapeHtml(url)}"${titleAttribute} rel="noreferrer noopener">${label}</a>`;
};
renderer.image = ({ href, title, text }) => {
	const url = safeUrl(href);
	if (!url) return escapeHtml(text);
	const titleAttribute = title ? ` title="${escapeHtml(title)}"` : '';
	return `<img src="${escapeHtml(url)}" alt="${escapeHtml(text)}"${titleAttribute} loading="lazy" referrerpolicy="no-referrer">`;
};

export function renderSafeMarkdown(content: string) {
	return marked.parse(content, { breaks: true, gfm: true, renderer }) as string;
}

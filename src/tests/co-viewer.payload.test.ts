import { describe, expect, it } from 'vitest';
import {
	CO_VIEWER_MAX_CONTENT_LENGTH,
	MAX_CHAT_MESSAGE_LENGTH,
	buildCoViewerPayload
} from '$lib/chat/co-viewer-payload';
import { CO_VIEWER_MODES } from '$lib/types/co-viewer';
import { linkLabel, sharedContextFor } from '$lib/chat/shared-context';
import type { ImageAttachment, UrlContext } from '$lib/types/multimodal';

const LINK: UrlContext = {
	url: 'https://www.example.com/post/1',
	title: 'A viral post',
	content: 'Preview text.'
};
const SHOT: ImageAttachment = {
	id: 'img-1',
	name: 'screenshot.png',
	mediaType: 'image/png',
	dataUrl: 'data:image/png;base64,AAAA'
};

describe('buildCoViewerPayload', () => {
	it.each(CO_VIEWER_MODES)('%s: text at the composer limit still fits the chat limit', (mode) => {
		const payload = buildCoViewerPayload({
			content: 'x'.repeat(CO_VIEWER_MAX_CONTENT_LENGTH),
			mode,
			images: []
		});
		expect(payload?.message.length).toBeLessThanOrEqual(MAX_CHAT_MESSAGE_LENGTH);
		expect(payload?.message.endsWith('x'.repeat(CO_VIEWER_MAX_CONTENT_LENGTH))).toBe(true);
	});

	it('caps pasted text that skips the composer limit', () => {
		const payload = buildCoViewerPayload({
			content: 'x'.repeat(MAX_CHAT_MESSAGE_LENGTH),
			mode: 'reflect_on_my_reaction',
			images: []
		});
		expect(payload?.message.length).toBeLessThanOrEqual(MAX_CHAT_MESSAGE_LENGTH);
	});

	it('carries the mode and the link preview', () => {
		const payload = buildCoViewerPayload({
			content: 'Look at this',
			mode: 'reality_check',
			images: [],
			urlContext: LINK
		});
		expect(payload?.options).toEqual({
			doNotRemember: true,
			coViewerMode: 'reality_check',
			urlContext: LINK
		});
		expect(payload?.message).toBe(
			'I brought something I saw online. Please reality check on it:\n\nLook at this'
		);
	});

	it('omits a removed chip entirely', () => {
		const payload = buildCoViewerPayload({
			content: 'Look at this',
			mode: 'read_the_room',
			images: [],
			urlContext: null
		});
		expect(payload?.options).not.toHaveProperty('urlContext');
		expect(payload?.options).not.toHaveProperty('images');
		expect(payload?.options.coViewerMode).toBe('read_the_room');
	});

	it('sends screenshots and allows an attachment-only submission', () => {
		const payload = buildCoViewerPayload({
			content: '  ',
			mode: 'help_me_respond',
			images: [SHOT],
			urlContext: LINK
		});
		expect(payload?.options.images).toEqual([SHOT]);
		expect(payload?.message).toBe(
			'I brought something I saw online (a screenshot and a link). Please help me respond on it.'
		);
	});

	it('returns null when there is nothing to send', () => {
		expect(
			buildCoViewerPayload({ content: ' ', mode: 'read_the_room', images: [], urlContext: null })
		).toBeNull();
	});
});

describe('sharedContextFor', () => {
	it('labels images, videos and links in display order', () => {
		expect(
			sharedContextFor({
				images: [SHOT],
				videos: [{ name: 'clip.mp4' }],
				urlContext: LINK
			})
		).toEqual([
			{ kind: 'image', label: 'screenshot.png' },
			{ kind: 'video', label: 'clip.mp4' },
			{ kind: 'link', label: 'A viral post' }
		]);
	});

	it('falls back to the host for an untitled link', () => {
		expect(linkLabel({ ...LINK, title: ' ' })).toBe('example.com');
		expect(sharedContextFor({})).toEqual([]);
	});
});

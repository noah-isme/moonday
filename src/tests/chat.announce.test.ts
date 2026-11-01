import { describe, expect, it } from 'vitest';
import { replyAnnouncement, shouldAnnounce } from '$lib/chat/announce';

describe('replyAnnouncement', () => {
	it('strips markdown', () => {
		expect(replyAnnouncement('Luna', '## Hi\n**bold** and [a link](http://x.y) `code`')).toBe(
			'Luna said: Hi bold and a link code'
		);
	});
	it('truncates on a word boundary with an ellipsis', () => {
		const out = replyAnnouncement('Luna', 'alpha beta gamma delta', 12);
		expect(out).toBe('Luna said: alpha beta…');
	});
	it('leaves short text alone', () => {
		expect(replyAnnouncement('Luna', 'Hello there')).toBe('Luna said: Hello there');
	});
});

describe('shouldAnnounce', () => {
	const reply = { role: 'assistant' as const, content: 'Hi' };
	it('announces when a stream finishes with a reply', () => {
		expect(shouldAnnounce(true, false, reply)).toBe(true);
	});
	it('does not announce while streaming or when idle', () => {
		expect(shouldAnnounce(true, true, reply)).toBe(false);
		expect(shouldAnnounce(false, false, reply)).toBe(false);
	});
	it('skips empty, user, interrupted or missing messages', () => {
		expect(shouldAnnounce(true, false, { ...reply, content: '  ' })).toBe(false);
		expect(shouldAnnounce(true, false, { ...reply, role: 'user' })).toBe(false);
		expect(shouldAnnounce(true, false, { ...reply, interrupted: true })).toBe(false);
		expect(shouldAnnounce(true, false, undefined)).toBe(false);
	});
});

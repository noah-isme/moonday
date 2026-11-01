import { describe, expect, it } from 'vitest';
import { shouldSubmitOnEnter } from '$lib/chat/composer';

const key = (o: Partial<Parameters<typeof shouldSubmitOnEnter>[0]>) => ({
	key: 'Enter',
	shiftKey: false,
	isComposing: false,
	keyCode: 13,
	...o
});

describe('shouldSubmitOnEnter', () => {
	it('submits on plain Enter', () => {
		expect(shouldSubmitOnEnter(key({}))).toBe(true);
	});
	it('does not submit on Shift+Enter', () => {
		expect(shouldSubmitOnEnter(key({ shiftKey: true }))).toBe(false);
	});
	it('does not submit while composing', () => {
		expect(shouldSubmitOnEnter(key({ isComposing: true }))).toBe(false);
	});
	it('does not submit on keyCode 229', () => {
		expect(shouldSubmitOnEnter(key({ keyCode: 229 }))).toBe(false);
	});
	it('ignores other keys', () => {
		expect(shouldSubmitOnEnter(key({ key: 'a' }))).toBe(false);
	});
});

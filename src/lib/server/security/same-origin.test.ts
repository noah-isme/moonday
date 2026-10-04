import { describe, expect, it } from 'vitest';
import { isSameOriginFetch } from './same-origin';

const withSite = (value?: string) =>
	new Headers(value === undefined ? {} : { 'Sec-Fetch-Site': value });

describe('isSameOriginFetch', () => {
	it('allows same-origin fetches and user-initiated navigations', () => {
		expect(isSameOriginFetch(withSite('same-origin'))).toBe(true);
		expect(isSameOriginFetch(withSite('none'))).toBe(true);
		expect(isSameOriginFetch(withSite(' Same-Origin '))).toBe(true);
	});

	it('allows requests without the header (non-browser clients)', () => {
		expect(isSameOriginFetch(withSite())).toBe(true);
	});

	it('rejects cross-site, same-site, empty and unknown values', () => {
		expect(isSameOriginFetch(withSite('cross-site'))).toBe(false);
		expect(isSameOriginFetch(withSite('same-site'))).toBe(false);
		expect(isSameOriginFetch(withSite(''))).toBe(false);
		expect(isSameOriginFetch(withSite('whatever'))).toBe(false);
	});
});

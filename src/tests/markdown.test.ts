import { describe, expect, it } from 'vitest';
import { renderSafeMarkdown } from '$lib/components/markdown';

describe('safe assistant markdown', () => {
	it('renders formatting while escaping raw HTML', () => {
		const html = renderSafeMarkdown('**hello** <img src=x onerror=alert(1)>');

		expect(html).toContain('<strong>hello</strong>');
		expect(html).not.toContain('<img');
		expect(html).toContain('&lt;img');
	});

	it('removes executable and tracking-prone URLs', () => {
		const html = renderSafeMarkdown(
			'[run](javascript:alert(1)) ![pixel](data:image/svg+xml,<svg>)'
		);

		expect(html).not.toContain('javascript:');
		expect(html).not.toContain('<img');
		expect(html).toContain('run');
	});

	it('keeps ordinary HTTPS links with safe attributes', () => {
		const html = renderSafeMarkdown('[MOONDAY](https://example.com)');

		expect(html).toContain('href="https://example.com"');
		expect(html).toContain('rel="noreferrer noopener"');
	});
});

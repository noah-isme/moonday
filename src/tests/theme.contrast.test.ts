import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/routes/layout.css', 'utf8');

function block(start: RegExp): string {
	const m = start.exec(css);
	if (!m) throw new Error(`block not found: ${start}`);
	const open = css.indexOf('{', m.index);
	let depth = 0;
	for (let i = open; i < css.length; i++) {
		if (css[i] === '{') depth++;
		else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
	}
	throw new Error('unbalanced block');
}

function tokens(body: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const m of body.matchAll(/--color-([a-z-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
	return out;
}

const dark = tokens(block(/@theme\s*\{/));
const light = { ...dark, ...tokens(block(/html\[data-theme='light'\]\s*\{/)) };

function rgb(hex: string): [number, number, number] {
	const m = /^#([0-9a-f]{6})$/i.exec(hex);
	if (!m) throw new Error(`not a 6-digit hex: ${hex}`);
	const n = parseInt(m[1], 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(hex: string): number {
	const [r, g, b] = rgb(hex).map((c) => {
		const s = c / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

const themes = { dark, light } as const;

describe.each(Object.entries(themes))('%s theme contrast', (_name, t) => {
	it('text colours reach 4.5 on background and raised surface', () => {
		for (const text of ['soft-white', 'pale-silver', 'slate-gray']) {
			for (const bg of ['deep-navy', 'surface-raised']) {
				expect(contrast(t[text], t[bg]), `${text} on ${bg}`).toBeGreaterThanOrEqual(4.5);
			}
		}
	});

	it('accent colours reach 3.0 on the background', () => {
		for (const accent of ['violet-glow', 'cyan-glow', 'moon-amber', 'soft-red', 'calm-green']) {
			expect(contrast(t[accent], t['deep-navy']), accent).toBeGreaterThanOrEqual(3);
		}
	});

	it('filled-button pairs (text-deep-navy on accent) reach 4.5', () => {
		for (const fill of ['violet-glow', 'cyan-glow', 'moon-amber']) {
			expect(contrast(t['deep-navy'], t[fill]), `deep-navy on ${fill}`).toBeGreaterThanOrEqual(4.5);
		}
	});
});

describe('token declarations', () => {
	it('declares every semantic token in both themes', () => {
		for (const name of [
			'surface',
			'surface-raised',
			'surface-sunken',
			'border-subtle',
			'shadow',
			'glow-cyan',
			'glow-violet'
		]) {
			expect(dark[name], name).toBeTruthy();
			expect(light[name], name).toBeTruthy();
		}
	});
});

/**
 * Rasterises the app favicon into the PNG icons referenced by
 * static/manifest.webmanifest, using Playwright's bundled Chromium (already a
 * dev dependency for e2e), so no image library is added to the project.
 *
 *   bun run icons:generate
 *
 * Outputs static/icons/icon-192.png, icon-512.png and icon-512-maskable.png.
 * The PNGs are committed; re-run only when the favicon changes.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = `${root}src/lib/assets/favicon.svg`;
const outDir = `${root}static/icons`;

/** Same value as `background_color` in the manifest and `--color-deep-navy` (dark). */
const BACKGROUND = '#061716';

interface IconSpec {
	file: string;
	size: number;
	/** Fraction of the canvas the artwork may occupy. */
	artwork: number;
}

const ICONS: IconSpec[] = [
	{ file: 'icon-192.png', size: 192, artwork: 0.72 },
	{ file: 'icon-512.png', size: 512, artwork: 0.72 },
	// Maskable icons can be cropped to a circle of 80% diameter; keep the artwork
	// well inside that safe zone.
	{ file: 'icon-512-maskable.png', size: 512, artwork: 0.56 }
];

function pageFor(svg: string, { size, artwork }: IconSpec): string {
	const inner = Math.round(size * artwork);
	const encoded = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
	return `<!doctype html><html><head><style>
		html, body { margin: 0; width: ${size}px; height: ${size}px; background: ${BACKGROUND}; }
		body { display: grid; place-items: center; }
		img { width: ${inner}px; height: ${inner}px; object-fit: contain; }
	</style></head><body><img src="${encoded}" alt=""></body></html>`;
}

async function main() {
	const svg = await readFile(source, 'utf8');
	const browser = await chromium.launch();
	try {
		for (const icon of ICONS) {
			const page = await browser.newPage({
				viewport: { width: icon.size, height: icon.size },
				deviceScaleFactor: 1
			});
			await page.setContent(pageFor(svg, icon));
			await page.locator('img').evaluate((img: HTMLImageElement) => img.decode());
			const png = await page.screenshot({ type: 'png', omitBackground: false });
			await writeFile(`${outDir}/${icon.file}`, png);
			await page.close();
			console.log(`wrote static/icons/${icon.file} (${png.length} bytes)`);
		}
	} finally {
		await browser.close();
	}
}

await main();

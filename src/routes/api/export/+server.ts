import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDefaultUser } from '$lib/server/db/queries/users';
import { collectUserExport } from '$lib/server/db/queries/export';
import { renderExportMarkdown } from '$lib/server/export/markdown';
import { isSameOriginFetch } from '$lib/server/security/same-origin';
import { logError, logWarn } from '$lib/server/logging';

/**
 * GET /api/export?format=json|markdown — read-only download of the local
 * user's data. Only GET is exported, so SvelteKit answers other methods 405.
 *
 * Access control: the global hook already restricts every request to loopback
 * clients and an allow-listed Host header (DNS rebinding). This route adds a
 * `Sec-Fetch-Site` check so a cross-site page cannot trigger the download.
 * The body never includes embeddings, provider logs, feedback, or any
 * configuration value; see `collectUserExport` for the column allow-list.
 */

const FORMATS = {
	json: { contentType: 'application/json', extension: 'json' },
	markdown: { contentType: 'text/markdown; charset=utf-8', extension: 'md' }
} as const;
type ExportFormat = keyof typeof FORMATS;

function parseFormat(value: string | null): ExportFormat | null {
	if (value === null || value === '') return 'json';
	return value === 'json' || value === 'markdown' ? value : null;
}

export const GET: RequestHandler = async ({ request, url }) => {
	if (!isSameOriginFetch(request.headers)) {
		return json({ error: 'Cross-site requests are not allowed.' }, { status: 403 });
	}

	const format = parseFormat(url.searchParams.get('format'));
	if (!format) {
		return json({ error: 'format must be "json" or "markdown".' }, { status: 400 });
	}

	try {
		// Never creates a user: an empty install has nothing to export.
		const user = await getDefaultUser();
		if (!user) return json({ error: 'No user data to export.' }, { status: 404 });

		const data = await collectUserExport(user.id);
		if (data.undecryptableRows > 0) {
			// Count only: never row ids or content.
			logWarn('export.undecryptable_rows', {
				route: '/api/export',
				count: data.undecryptableRows
			});
		}
		const body = format === 'json' ? JSON.stringify(data, null, 2) : renderExportMarkdown(data);
		const { contentType, extension } = FORMATS[format];
		const date = data.exportedAt.slice(0, 10); // YYYY-MM-DD (UTC)

		return new Response(body, {
			status: 200,
			headers: {
				'Content-Type': contentType,
				'Content-Disposition': `attachment; filename="moonday-export-${date}.${extension}"`,
				'Cache-Control': 'no-store',
				'X-Content-Type-Options': 'nosniff'
			}
		});
	} catch (error) {
		// Generic message only; the logger redacts, and no row content is in the error.
		logError('export.route_failed', error, { route: '/api/export', operation: format });
		return json(
			{ error: 'Export failed.' },
			{ status: 500, headers: { 'Cache-Control': 'no-store' } }
		);
	}
};

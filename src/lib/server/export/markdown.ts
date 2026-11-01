import type { ExportMessage, UserExport } from '$lib/server/db/queries/export';
import { SYNCED_PREFERENCE_KEYS, sanitizePreferences } from '$lib/settings/preferences';

/**
 * Pure Markdown rendering of a user export. No I/O; deterministic for a given
 * input. Collections are sorted by their timestamp/date key only; entries with
 * equal keys keep the collector's order (stable sort), never a random-id order.
 *
 * Stored text is user- or model-written and must not be able to change the
 * document's structure or smuggle markup:
 * - `&`, `<` and `>` are entity-escaped (`&` first) so a viewer that renders
 *   inline HTML never interprets stored text as markup or as an entity.
 * - Single-line fields (headings, list items, labels) collapse line breaks to
 *   a space, so they cannot start a new line.
 * - Multi-line bodies (message and memory content, summaries) are rendered as
 *   a block quote with every line prefixed by `> `, so no stored line starts
 *   at column 0 (no fake headings or speaker labels).
 * - Link targets (inline `](…)` and reference `]: …`) whose scheme is not
 *   http(s), mailto, tel or relative are neutralised by escaping the bracket
 *   syntax, so they render as plain text.
 */
export function escapeMarkdownText(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Same allow-list as `safeUrl` in `src/lib/components/markdown.ts`. */
function isSafeLinkTarget(rawUrl: string): boolean {
	const value = rawUrl.trim();
	if (/^(?:https?:|mailto:|tel:)/i.test(value)) return true;
	return /^(?:\/(?!\/)|\.{1,2}\/|#)/.test(value);
}

/**
 * Escapes `](` / `]:` before a target outside the allow-list (`\\(` / `\\:` render literally).
 * The target is read with a lookahead so every occurrence is checked on its own
 * (momus round 2: consecutive links must not hide a later `javascript:` target).
 */
export function neutraliseUnsafeLinks(value: string): string {
	return value.replace(
		/\]([(:])(?=(\s*)(\S*))/g,
		(match, opener: string, _space: string, target: string) =>
			isSafeLinkTarget(target) ? match : `]\\${opener}`
	);
}

const LINE_BREAKS = /(?:\r\n|\r|\n)+/g;
const isEmpty = (value: string | null | undefined): value is null | undefined | '' =>
	value == null || value.trim() === '';
const safeText = (value: string) => neutraliseUnsafeLinks(escapeMarkdownText(value));

/** Single-line field: line breaks collapse to one space. */
const text = (value: string | null | undefined): string =>
	isEmpty(value) ? '—' : safeText(value.replace(LINE_BREAKS, ' '));

/** Multi-line body: every line is quoted so none can start at column 0. */
function quoted(value: string | null | undefined): string[] {
	if (isEmpty(value)) return ['> —'];
	return safeText(value)
		.split(/\r\n|\r|\n/)
		.map((line) => (line.trim() === '' ? '>' : `> ${line}`));
}

/** Stable order by the given key; equal keys keep the input order. */
function sortBy<T>(items: T[], key: (item: T) => string): T[] {
	return [...items].sort((a, b) => {
		const ka = key(a);
		const kb = key(b);
		return ka === kb ? 0 : ka < kb ? -1 : 1;
	});
}

const day = (isoString: string) => isoString.slice(0, 10);

const PREFERENCE_LABELS: Record<(typeof SYNCED_PREFERENCE_KEYS)[number], string> = {
	proactiveCheckInsEnabled: 'Proactive check-ins',
	proactiveCheckInFrequency: 'Check-in frequency',
	proactiveCheckInTime: 'Check-in time',
	localEmergencyNumber: 'Local emergency number',
	onboardingCompleted: 'Welcome tour completed'
};

function formatPreference(value: unknown): string {
	if (typeof value === 'boolean') return value ? 'yes' : 'no';
	if (value === '') return '(cleared)';
	return String(value);
}

function speaker(role: string): string {
	if (role === 'user') return 'You';
	if (role === 'assistant') return 'MOONDAY';
	return text(role.charAt(0).toUpperCase() + role.slice(1));
}

function renderMessage(message: ExportMessage): string[] {
	return [`**${speaker(message.role)}:**`, ...quoted(message.content)];
}

export function renderExportMarkdown(data: UserExport): string {
	const lines: string[] = [];
	const section = (title: string, count: number) => {
		lines.push(`## ${title} (${count})`, '');
		if (count === 0) lines.push('_None._', '');
	};

	lines.push('# MOONDAY export', '');
	lines.push(`- Exported: ${data.exportedAt}`);
	lines.push(`- Schema version: ${data.app.schemaVersion}`);
	if (data.undecryptableRows > 0) {
		lines.push(
			`- ${data.undecryptableRows} item(s) could not be decrypted and appear as "[could not decrypt]".`
		);
	}
	lines.push('', 'This file contains your private data in plain text. Keep it somewhere safe.', '');

	lines.push('## Profile', '');
	lines.push(`- Name: ${text(data.profile.name)}`);
	lines.push(`- Bio: ${text(data.profile.bio)}`);
	lines.push(`- Occupation: ${text(data.profile.occupation)}`, '');

	// Synced keys only, in a fixed order; anything else in the object is ignored.
	const preferences = sanitizePreferences(data.profile.preferences);
	const preferenceLines = SYNCED_PREFERENCE_KEYS.filter((key) => key in preferences).map(
		(key) => `- ${PREFERENCE_LABELS[key]}: ${text(formatPreference(preferences[key]))}`
	);
	lines.push('## Preferences', '');
	lines.push(...(preferenceLines.length > 0 ? preferenceLines : ['_None set._']), '');

	section('Memories', data.memories.length);
	for (const memory of sortBy(data.memories, (m) => m.createdAt)) {
		lines.push(`### ${text(memory.title)}`, '');
		lines.push(
			`- Type: ${text(memory.type)}`,
			`- Importance: ${memory.importance}`,
			`- Confidence: ${memory.confidence}`,
			`- Sensitive: ${memory.isSensitive ? 'yes' : 'no'}`,
			`- Created: ${memory.createdAt}`,
			`- Updated: ${memory.updatedAt}`,
			'',
			...quoted(memory.content),
			''
		);
	}

	section('Mood logs', data.moodLogs.length);
	for (const log of sortBy(data.moodLogs, (m) => m.createdAt)) {
		const parts = [`${log.createdAt}: ${text(log.moodLabel)} (${log.moodScore})`];
		if (log.energyLevel !== null) parts.push(`energy ${log.energyLevel}`);
		if (log.stressLevel !== null) parts.push(`stress ${log.stressLevel}`);
		if (log.note) parts.push(`note: ${text(log.note)}`);
		lines.push(`- ${parts.join(', ')}`);
	}
	if (data.moodLogs.length > 0) lines.push('');

	section('Daily reflections', data.dailyReflections.length);
	for (const reflection of sortBy(data.dailyReflections, (r) => r.date)) {
		lines.push(`### ${text(reflection.date)}`, '');
		lines.push(
			`- Mood: ${text(reflection.moodSummary)}`,
			`- Emotional summary: ${text(reflection.emotionalSummary)}`,
			`- Important events: ${text(reflection.importantEvents)}`,
			`- Suggested focus: ${text(reflection.suggestedFocus)}`,
			''
		);
	}

	section('Weekly reflections', data.weeklyReflections.length);
	for (const reflection of sortBy(data.weeklyReflections, (r) => r.weekStart)) {
		lines.push(`### Week of ${text(reflection.weekStart)}`, '');
		lines.push(
			`- Summary: ${text(reflection.summary)}`,
			`- What helped: ${text(reflection.whatHelped)}`,
			`- What felt heavy: ${text(reflection.whatFeltHeavy)}`,
			`- Suggested focus: ${text(reflection.suggestedFocus)}`,
			`- Status: ${text(reflection.status)}`
		);
		if (reflection.correction) lines.push(`- Correction: ${text(reflection.correction)}`);
		lines.push('');
	}

	section('Conversations', data.conversations.length);
	for (const conversation of sortBy(data.conversations, (c) => c.createdAt)) {
		lines.push(`### ${text(conversation.title)} (${day(conversation.createdAt)})`, '');
		if (!isEmpty(conversation.summary)) {
			lines.push('_Summary:_', ...quoted(conversation.summary), '');
		}
		for (const message of sortBy(conversation.messages, (m) => m.createdAt)) {
			lines.push(...renderMessage(message), '');
		}
	}

	return `${lines.join('\n').trimEnd()}\n`;
}

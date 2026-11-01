import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { aiRouter } from '$lib/server/ai/router';
import { promiseWithTimeout } from '$lib/server/ai/timeout';
import { getOrCreateDefaultUser } from '$lib/server/chat/profiles';
import { MIN_NARRATIVE_POINTS } from '$lib/server/emotion/narrative';
import type { EmotionWeekSummary } from '$lib/server/emotion/summarize';
import { loadEmotionWeekSummary } from '$lib/server/journal/emotion-week';
import { startOfWeek } from '$lib/server/journal/weekly';
import { checkRateLimit } from '$lib/server/rateLimiter';
import { logError, logWarn } from '$lib/server/logging';
import { matchesDiagnosticLanguage } from '$lib/safety/blocklist';

const NARRATIVE_TIMEOUT_MS = 20_000;
/** The prompt asks for at most 90 words; anything far past that is discarded. */
const MAX_NARRATIVE_WORDS = 140;

const SYSTEM_PROMPT = `You are MOONDAY, a gentle personal emotional navigator, writing a short reflection on someone's week.
You receive only aggregate numbers: mood scores on a -5 (heavier) to 5 (lighter) scale from check-ins and chat tone, the most frequent emotion labels, and notable day-to-day shifts.
Rules:
- Write at most 90 words, in second person, warm and plain.
- Use tentative language ("seemed", "leaned toward", "might"). Describe patterns in what was logged, never what the person "has".
- Never diagnose, never name or suggest a mental health condition, never mention symptoms or disorders.
- Do not give medical, clinical or therapeutic advice and do not tell the person what they should do.
- Return only the paragraph: no headings, lists, markdown or quotes.`;

function describeSummary(summary: EmotionWeekSummary) {
	const days = summary.dailyAverages
		.map((day) => `${day.date}: ${day.average === null ? 'no data' : day.average}`)
		.join(', ');
	const emotions = summary.topEmotions.length
		? summary.topEmotions
				.map((emotion) => `${emotion.label} (${Math.round(emotion.share * 100)}%)`)
				.join(', ')
		: 'none';
	const shifts = summary.notableShifts.length
		? summary.notableShifts.map((shift) => `${shift.date}: ${shift.from} to ${shift.to}`).join(', ')
		: 'none';
	return `Week starting ${summary.weekStart}.
Check-ins: ${summary.sampleSize.moods}; chat messages with a tone: ${summary.sampleSize.messages}.
Average mood: ${summary.averageMood ?? 'unknown'}; last week: ${summary.previousAverageMood ?? 'unknown'}; change: ${summary.delta ?? 'unknown'}.
Daily averages: ${days}.
Most frequent emotions: ${emotions}.
Notable shifts: ${shifts}.`;
}

function cleanNarrative(content: string) {
	const text = content
		.trim()
		.replace(/^["'“]|["'”]$/g, '')
		.trim();
	if (!text) return null;
	if (text.split(/\s+/).length > MAX_NARRATIVE_WORDS) return null;
	if (matchesDiagnosticLanguage(text)) return null;
	return text;
}

export const POST: RequestHandler = async (event) => {
	let ip = 'unknown';
	try {
		ip = event.getClientAddress();
	} catch {
		// Fallback
	}
	const rateLimit = checkRateLimit(`journal-narrative:${ip}`, { limit: 5, windowMs: 60 * 1000 });
	if (!rateLimit.success) {
		return json(
			{
				error: {
					code: 'TOO_MANY_REQUESTS',
					message: 'Rate limit exceeded. Please try again later.'
				}
			},
			{
				status: 429,
				headers: {
					'Retry-After': Math.ceil((rateLimit.resetTime - Date.now()) / 1000).toString()
				}
			}
		);
	}

	let summary: EmotionWeekSummary;
	try {
		const user = await getOrCreateDefaultUser();
		summary = await loadEmotionWeekSummary(user.id, startOfWeek());
	} catch (error) {
		logError('journal.narrative.load_failed', error, {
			route: 'journal/weekly/narrative',
			operation: 'load'
		});
		return json(
			{ error: { code: 'DATABASE_ERROR', message: 'Unable to load this week’s summary.' } },
			{ status: 500 }
		);
	}

	const deterministic = () =>
		json({ weekStart: summary.weekStart, narrative: summary.narrative, source: 'deterministic' });

	// Too little data to reflect on: the sparse template is the honest answer.
	if (summary.sampleSize.moods + summary.sampleSize.messages < MIN_NARRATIVE_POINTS) {
		return deterministic();
	}

	const controller = new AbortController();
	try {
		const result = await promiseWithTimeout(
			aiRouter.generateChat('reflection_deep', {
				messages: [
					{ role: 'system', content: SYSTEM_PROMPT },
					{ role: 'user', content: describeSummary(summary) }
				],
				signal: controller.signal
			}),
			NARRATIVE_TIMEOUT_MS,
			'Weekly narrative timed out.'
		);
		const narrative = cleanNarrative(result.content);
		if (!narrative) {
			logWarn('journal.narrative.rejected', {
				route: 'journal/weekly/narrative',
				provider: result.provider,
				model: result.model
			});
			return deterministic();
		}
		return json({ weekStart: summary.weekStart, narrative, source: 'ai' });
	} catch (error) {
		controller.abort();
		logError('journal.narrative.generate_failed', error, {
			route: 'journal/weekly/narrative',
			operation: 'generate'
		});
		return deterministic();
	}
};

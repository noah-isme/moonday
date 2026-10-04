import { browser } from '$app/environment';
import { SvelteDate } from 'svelte/reactivity';
import { emotionHex, isEmotionLabel } from '$lib/emotion/palette';
import { uiStore } from './ui.svelte';

export interface MoodLog {
	id: string;
	moodLabel: string;
	moodScore: number; // -5 to 5
	energyLevel: number; // 1 to 5
	stressLevel: number; // 1 to 5
	note: string;
	createdAt: string;
}

export type MoodIconName =
	| 'happy'
	| 'motivated'
	| 'hopeful'
	| 'calm'
	| 'neutral'
	| 'tired'
	| 'confused'
	| 'anxious'
	| 'sad'
	| 'lonely'
	| 'angry'
	| 'overwhelmed';

export const MOODS: {
	label: MoodIconName;
	icon: MoodIconName;
	score: number;
	/** Palette colour for this emotion (see `$lib/emotion/palette`). */
	hex: string;
}[] = [
	{
		label: 'happy',
		icon: 'happy',
		score: 4,
		hex: emotionHex('happy')
	},
	{
		label: 'motivated',
		icon: 'motivated',
		score: 5,
		hex: emotionHex('motivated')
	},
	{
		label: 'hopeful',
		icon: 'hopeful',
		score: 3,
		hex: emotionHex('hopeful')
	},
	{
		label: 'calm',
		icon: 'calm',
		score: 2,
		hex: emotionHex('calm')
	},
	{
		label: 'neutral',
		icon: 'neutral',
		score: 0,
		hex: emotionHex('neutral')
	},
	{
		label: 'tired',
		icon: 'tired',
		score: -1,
		hex: emotionHex('tired')
	},
	{
		label: 'confused',
		icon: 'confused',
		score: -2,
		hex: emotionHex('confused')
	},
	{
		label: 'anxious',
		icon: 'anxious',
		score: -3,
		hex: emotionHex('anxious')
	},
	{
		label: 'sad',
		icon: 'sad',
		score: -4,
		hex: emotionHex('sad')
	},
	{
		label: 'lonely',
		icon: 'lonely',
		score: -3,
		hex: emotionHex('lonely')
	},
	{
		label: 'angry',
		icon: 'angry',
		score: -4,
		hex: emotionHex('angry')
	},
	{
		label: 'overwhelmed',
		icon: 'overwhelmed',
		score: -5,
		hex: emotionHex('overwhelmed')
	}
];

// Helper to generate some dummy historical data if none exists
export class MoodStore {
	logs = $state<MoodLog[]>([]);
	checkedInToday = $derived.by(() => {
		if (this.logs.length === 0) return false;
		const todayStr = new SvelteDate().toDateString();
		return this.logs.some((log) => new SvelteDate(log.createdAt).toDateString() === todayStr);
	});

	currentCheckIn = $state<{
		moodLabel: string;
		moodScore: number;
		energyLevel: number;
		stressLevel: number;
		note: string;
	}>({
		moodLabel: 'calm',
		moodScore: 2,
		energyLevel: 3,
		stressLevel: 3,
		note: ''
	});

	constructor() {
		if (!browser) return;

		// Start empty rather than seeding invented check-ins. These logs drive the
		// mood trend chart and weekly reflection, so fabricated entries would put
		// feelings the user never recorded into their own emotional history.
		const saved = localStorage.getItem('moonday_mood_logs');
		if (!saved) return;

		try {
			const parsed = JSON.parse(saved);
			if (Array.isArray(parsed)) this.logs = parsed;
		} catch (e) {
			console.error('Failed to parse cached mood logs:', e);
			localStorage.removeItem('moonday_mood_logs');
		}
	}

	selectMood(label: string) {
		const mood = MOODS.find((m) => m.label === label);
		if (mood) {
			this.currentCheckIn.moodLabel = label;
			this.currentCheckIn.moodScore = mood.score;
		}
	}

	async submitCheckIn() {
		const newLog: MoodLog = {
			id: crypto.randomUUID(),
			moodLabel: this.currentCheckIn.moodLabel,
			moodScore: this.currentCheckIn.moodScore,
			energyLevel: this.currentCheckIn.energyLevel,
			stressLevel: this.currentCheckIn.stressLevel,
			note: this.currentCheckIn.note,
			createdAt: new SvelteDate().toISOString()
		};

		// The moon reflects a deliberate check-in right away, bypassing the affect hold.
		if (isEmotionLabel(newLog.moodLabel)) {
			uiStore.setAffect(
				{ label: newLog.moodLabel, confidence: 1, moodScore: newLog.moodScore },
				{ force: true }
			);
		}

		this.logs = [newLog, ...this.logs];
		if (browser) {
			localStorage.setItem('moonday_mood_logs', JSON.stringify(this.logs));
		}

		// Reset note field
		this.currentCheckIn.note = '';

		// Optional: post to backend API /api/mood
		try {
			await fetch('/api/mood', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(newLog)
			});
		} catch {
			console.log('API is offline or mock environment active. Saved locally.');
		}
	}

	deleteLog(id: string) {
		this.logs = this.logs.filter((log) => log.id !== id);
		if (browser) {
			localStorage.setItem('moonday_mood_logs', JSON.stringify(this.logs));
		}
	}
}

export const moodStore = new MoodStore();

import { browser } from '$app/environment';
import {
	DEFAULT_AI_MODEL,
	DEFAULT_AI_PROVIDER,
	DEFAULT_PROVIDER_MODELS,
	type ProviderName
} from '$lib/config/provider-defaults';
import {
	SETTINGS_STORAGE_KEY,
	parseSettings,
	sanitizeEmergencyNumber,
	serializeSettings,
	type ThemePreference
} from '$lib/settings/persistence';

export class SettingsStore {
	provider = $state<ProviderName>(DEFAULT_AI_PROVIDER);
	model = $state<string>(DEFAULT_AI_MODEL);
	responseLanguage = $state<'auto' | 'en' | 'id'>('auto');
	voiceInputEnabled = $state<boolean>(true);
	voiceOutputEnabled = $state<boolean>(true);
	voiceRate = $state<number>(1.15);
	voiceName = $state<string>('');
	memoryExtractionEnabled = $state<boolean>(true);
	proactiveCheckInsEnabled = $state<boolean>(true);
	proactiveCheckInFrequency = $state<'daily' | 'weekdays'>('daily');
	proactiveCheckInTime = $state<'morning' | 'afternoon' | 'evening'>('morning');
	localEmergencyNumber = $state<string>('');
	theme = $state<ThemePreference>('dark');
	checkInRemindersEnabled = $state<boolean>(false);

	constructor() {
		if (browser) {
			const saved = parseSettings(localStorage.getItem(SETTINGS_STORAGE_KEY));
			this.provider = saved.provider;
			this.model = saved.model;
			this.responseLanguage = saved.responseLanguage;
			this.voiceInputEnabled = saved.voiceInputEnabled;
			this.voiceOutputEnabled = saved.voiceOutputEnabled;
			this.voiceRate = saved.voiceRate;
			this.voiceName = saved.voiceName;
			this.memoryExtractionEnabled = saved.memoryExtractionEnabled;
			this.proactiveCheckInsEnabled = saved.proactiveCheckInsEnabled;
			this.proactiveCheckInFrequency = saved.proactiveCheckInFrequency;
			this.proactiveCheckInTime = saved.proactiveCheckInTime;
			this.localEmergencyNumber = saved.localEmergencyNumber;
			this.theme = saved.theme;
			this.checkInRemindersEnabled = saved.checkInRemindersEnabled;

			// Auto save settings when changed
			$effect.root(() => {
				$effect(() => {
					localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(serializeSettings(this)));
				});
			});
		}
	}

	setProvider(provider: ProviderName) {
		this.provider = provider;
		this.model = DEFAULT_PROVIDER_MODELS[provider];
	}

	setModel(model: string) {
		this.model = model;
	}

	setResponseLanguage(language: 'auto' | 'en' | 'id') {
		this.responseLanguage = language;
	}

	toggleVoiceInput() {
		this.voiceInputEnabled = !this.voiceInputEnabled;
	}

	toggleVoiceOutput() {
		this.voiceOutputEnabled = !this.voiceOutputEnabled;
	}

	setVoiceRate(rate: number) {
		this.voiceRate = Math.min(1.3, Math.max(0.7, rate));
	}

	setVoiceName(name: string) {
		this.voiceName = name;
	}

	toggleMemoryExtraction() {
		this.memoryExtractionEnabled = !this.memoryExtractionEnabled;
	}

	toggleProactiveCheckIns() {
		this.proactiveCheckInsEnabled = !this.proactiveCheckInsEnabled;
	}

	setProactiveCheckInFrequency(frequency: 'daily' | 'weekdays') {
		this.proactiveCheckInFrequency = frequency;
	}

	setProactiveCheckInTime(time: 'morning' | 'afternoon' | 'evening') {
		this.proactiveCheckInTime = time;
	}

	setLocalEmergencyNumber(value: string) {
		this.localEmergencyNumber = sanitizeEmergencyNumber(value);
	}

	setTheme(theme: ThemePreference) {
		this.theme = theme;
	}

	setCheckInRemindersEnabled(enabled: boolean) {
		this.checkInRemindersEnabled = enabled;
	}

	async clearAllData() {
		if (browser) {
			try {
				await fetch('/api/memories', {
					method: 'DELETE',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ clearAll: true })
				});
			} catch (e) {
				console.error('Failed to clear database data:', e);
			}
			localStorage.clear();
			window.location.reload();
		}
	}
}

export const settingsStore = new SettingsStore();

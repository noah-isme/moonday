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
import {
	SETTINGS_DIRTY_STORAGE_KEY,
	SETTINGS_PENDING_SYNC_STORAGE_KEY,
	mergePreferences,
	parseDirtyKeys,
	parsePendingSync,
	pickSyncedPreferences,
	seedDirtyKeys,
	type SyncedPreferenceKey,
	type UserPreferences
} from '$lib/settings/preferences';

const SETTINGS_ENDPOINT = '/api/settings';
/** A hung initial GET must not keep `ready` (and so the welcome tour) false. */
const INITIAL_SYNC_TIMEOUT_MS = 5000;
const PATCH_DEBOUNCE_MS = 300;

export type PreferencesSyncState = 'local' | 'synced' | 'error';

function readStorage(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeStorage(key: string, value: unknown) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		// Storage full or blocked: the in-memory state still applies for this session.
	}
}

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
	onboardingCompleted = $state<boolean>(false);
	/**
	 * True once the initial `/api/settings` sync has resolved or failed (including the
	 * 5 s timeout), so UI gated on synced settings (the welcome tour) never flashes on
	 * the server render, before the parse, or before another device's values arrive.
	 */
	ready = $state<boolean>(false);
	/** 'local' until the first sync settles; 'error' after a failed GET or PATCH. */
	preferencesSyncState = $state<PreferencesSyncState>('local');
	/** Resolves when the initial server sync (and any push it triggers) has settled. */
	initialSync: Promise<void> = Promise.resolve();

	/** Synced keys the user changed on this device (`moonday_settings_dirty`). */
	private dirty: SyncedPreferenceKey[] = [];
	/** Writes that have not reached the server yet (`moonday_settings_pending_sync`). */
	private pending: UserPreferences = {};
	private initialSyncInFlight = false;
	private patchTimer: ReturnType<typeof setTimeout> | null = null;
	private queuedKeys: SyncedPreferenceKey[] = [];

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
			this.onboardingCompleted = saved.onboardingCompleted;

			const dirty = parseDirtyKeys(readStorage(SETTINGS_DIRTY_STORAGE_KEY));
			// Missing (not merely empty): first run after upgrade, push pre-existing choices once.
			this.dirty = dirty ?? seedDirtyKeys(pickSyncedPreferences(saved));
			if (dirty === null) this.persistDirty();
			this.pending = parsePendingSync(readStorage(SETTINGS_PENDING_SYNC_STORAGE_KEY));

			// Auto save settings when changed
			$effect.root(() => {
				$effect(() => {
					localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(serializeSettings(this)));
				});
			});

			this.initialSync = this.syncFromServer();
		}
	}

	private persistDirty() {
		writeStorage(SETTINGS_DIRTY_STORAGE_KEY, this.dirty);
	}

	private persistPending() {
		writeStorage(SETTINGS_PENDING_SYNC_STORAGE_KEY, this.pending);
	}

	private applyPreferences(values: UserPreferences) {
		if (values.proactiveCheckInsEnabled !== undefined)
			this.proactiveCheckInsEnabled = values.proactiveCheckInsEnabled;
		if (values.proactiveCheckInFrequency !== undefined)
			this.proactiveCheckInFrequency = values.proactiveCheckInFrequency;
		if (values.proactiveCheckInTime !== undefined)
			this.proactiveCheckInTime = values.proactiveCheckInTime;
		if (values.localEmergencyNumber !== undefined)
			this.localEmergencyNumber = values.localEmergencyNumber;
		if (values.onboardingCompleted !== undefined)
			this.onboardingCompleted = values.onboardingCompleted;
	}

	/**
	 * Initial load: localStorage is a cache, the server wins per key (see
	 * `mergePreferences`). Always ends with `ready = true`, also on failure or timeout.
	 */
	private async syncFromServer() {
		this.initialSyncInFlight = true;
		let server: unknown;
		try {
			const response = await fetch(SETTINGS_ENDPOINT, {
				signal: AbortSignal.timeout(INITIAL_SYNC_TIMEOUT_MS)
			});
			if (!response.ok) throw new Error(`GET ${SETTINGS_ENDPOINT} failed: ${response.status}`);
			const body = (await response.json()) as { preferences?: unknown } | null;
			server = body?.preferences ?? {};
		} catch (error) {
			// Offline, timed out or server error: keep the local values.
			this.initialSyncInFlight = false;
			this.preferencesSyncState = 'error';
			this.ready = true;
			console.warn('Could not load synced settings; using this device’s values.', error);
			return;
		}
		this.initialSyncInFlight = false;

		const { effective, toPush } = mergePreferences({
			local: pickSyncedPreferences(this),
			server,
			dirty: this.dirty,
			pending: this.pending
		});
		this.applyPreferences(effective);
		this.ready = true;

		if (Object.keys(toPush).length > 0) {
			await this.pushPreferences(toPush);
		} else {
			this.preferencesSyncState = 'synced';
		}
	}

	private async pushPreferences(patch: UserPreferences) {
		try {
			const response = await fetch(SETTINGS_ENDPOINT, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(patch)
			});
			if (!response.ok) throw new Error(`PATCH ${SETTINGS_ENDPOINT} failed: ${response.status}`);
			const pending: Record<string, unknown> = { ...this.pending };
			for (const [key, value] of Object.entries(patch)) {
				// A newer local edit queued meanwhile stays pending.
				if (pending[key] === value) delete pending[key];
			}
			this.pending = pending as UserPreferences;
			this.persistPending();
			this.preferencesSyncState = 'synced';
		} catch (error) {
			this.pending = { ...this.pending, ...patch };
			this.persistPending();
			this.preferencesSyncState = 'error';
			console.warn('Could not save synced settings; will retry on next load.', error);
		}
	}

	/** Records a local edit of a synced key and schedules a debounced PATCH. */
	private markSynced(key: SyncedPreferenceKey) {
		if (!browser) return;
		if (!this.dirty.includes(key)) this.dirty = [...this.dirty, key];
		this.persistDirty();
		if (this.initialSyncInFlight) {
			// The in-flight GET must not overwrite this edit; the merge pushes it.
			this.pending = { ...this.pending, [key]: pickSyncedPreferences(this)[key] };
			this.persistPending();
			return;
		}
		if (!this.queuedKeys.includes(key)) this.queuedKeys = [...this.queuedKeys, key];
		if (this.patchTimer) clearTimeout(this.patchTimer);
		this.patchTimer = setTimeout(() => {
			this.patchTimer = null;
			const values = pickSyncedPreferences(this);
			const patch: Record<string, unknown> = {};
			for (const queued of this.queuedKeys) patch[queued] = values[queued];
			this.queuedKeys = [];
			void this.pushPreferences(patch as UserPreferences);
		}, PATCH_DEBOUNCE_MS);
	}

	private cancelScheduledPatch() {
		if (this.patchTimer) clearTimeout(this.patchTimer);
		this.patchTimer = null;
		this.queuedKeys = [];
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
		this.markSynced('proactiveCheckInsEnabled');
	}

	setProactiveCheckInFrequency(frequency: 'daily' | 'weekdays') {
		this.proactiveCheckInFrequency = frequency;
		this.markSynced('proactiveCheckInFrequency');
	}

	setProactiveCheckInTime(time: 'morning' | 'afternoon' | 'evening') {
		this.proactiveCheckInTime = time;
		this.markSynced('proactiveCheckInTime');
	}

	setLocalEmergencyNumber(value: string) {
		this.localEmergencyNumber = sanitizeEmergencyNumber(value);
		this.markSynced('localEmergencyNumber');
	}

	setTheme(theme: ThemePreference) {
		this.theme = theme;
	}

	setCheckInRemindersEnabled(enabled: boolean) {
		this.checkInRemindersEnabled = enabled;
	}

	setOnboardingCompleted(completed: boolean) {
		this.onboardingCompleted = completed;
		this.markSynced('onboardingCompleted');
	}

	async clearAllData() {
		if (browser) {
			// A late debounced PATCH must not re-create preferences after the reset.
			this.cancelScheduledPatch();
			try {
				// Server first, so cleared preferences do not come back on the next load.
				const response = await fetch(SETTINGS_ENDPOINT, { method: 'DELETE' });
				if (!response.ok) throw new Error(`DELETE ${SETTINGS_ENDPOINT} failed: ${response.status}`);
			} catch (e) {
				console.error('Failed to reset synced settings:', e);
			}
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

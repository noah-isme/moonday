import { SETTINGS_STORAGE_KEY, type ThemePreference } from '$lib/settings/persistence';

export type ResolvedTheme = 'dark' | 'light';

const PREFERENCES: readonly ThemePreference[] = ['dark', 'light', 'system'];

export function resolveTheme(pref: ThemePreference, systemPrefersLight: boolean): ResolvedTheme {
	if (pref === 'light') return 'light';
	if (pref === 'system') return systemPrefersLight ? 'light' : 'dark';
	return 'dark';
}

export function applyTheme(doc: Document, resolved: ResolvedTheme): void {
	doc.documentElement.dataset.theme = resolved;
}

/**
 * Reads the theme preference out of the persisted `moonday_settings` JSON.
 * Never throws; missing storage, missing key, bad JSON or an unknown value all
 * yield the default, `dark`.
 */
export function readStoredThemePreference(
	storage: Pick<Storage, 'getItem'> | null | undefined
): ThemePreference {
	try {
		const raw = storage?.getItem(SETTINGS_STORAGE_KEY);
		if (!raw) return 'dark';
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== 'object' || parsed === null) return 'dark';
		const theme = (parsed as Record<string, unknown>).theme;
		return PREFERENCES.find((p) => p === theme) ?? 'dark';
	} catch {
		return 'dark';
	}
}

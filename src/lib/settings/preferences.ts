import { z } from 'zod';
import {
	DEFAULT_SETTINGS,
	EMERGENCY_NUMBER_MAX_LENGTH,
	sanitizeEmergencyNumber
} from './persistence';

/**
 * Settings that are synced to the server (`user_profiles.preferences`). Every other
 * setting (theme, voice, provider/model, check-in reminders) stays on the device.
 * Client-safe: imported by the settings store, the `/api/settings` route and the
 * database schema (type only).
 */
export const SYNCED_PREFERENCE_KEYS = [
	'proactiveCheckInsEnabled',
	'proactiveCheckInFrequency',
	'proactiveCheckInTime',
	'localEmergencyNumber',
	'onboardingCompleted'
] as const;

export type SyncedPreferenceKey = (typeof SYNCED_PREFERENCE_KEYS)[number];

const emergencyNumberSchema = z
	.string()
	.max(EMERGENCY_NUMBER_MAX_LENGTH * 4)
	// '' is a deliberate clear; any other value must still contain a digit after sanitising.
	.refine((value) => value.trim() === '' || sanitizeEmergencyNumber(value) !== '', {
		message: 'Emergency number must contain at least one digit'
	})
	.transform((value) => sanitizeEmergencyNumber(value));

const preferenceShape = {
	proactiveCheckInsEnabled: z.boolean(),
	proactiveCheckInFrequency: z.enum(['daily', 'weekdays']),
	proactiveCheckInTime: z.enum(['morning', 'afternoon', 'evening']),
	localEmergencyNumber: emergencyNumberSchema,
	onboardingCompleted: z.boolean()
} satisfies Record<SyncedPreferenceKey, z.ZodType>;

export const userPreferencesSchema = z.object(preferenceShape).partial();

export type UserPreferences = z.infer<typeof userPreferencesSchema>;
export type SyncedPreferences = Required<UserPreferences>;

export function isSyncedPreferenceKey(value: unknown): value is SyncedPreferenceKey {
	return typeof value === 'string' && (SYNCED_PREFERENCE_KEYS as readonly string[]).includes(value);
}

/**
 * Pure: keeps only the synced keys whose value is valid; unknown keys and invalid
 * values are dropped one by one (never throws).
 */
export function sanitizePreferences(raw: unknown): UserPreferences {
	const result: Record<string, unknown> = {};
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return result;
	const record = raw as Record<string, unknown>;
	for (const key of SYNCED_PREFERENCE_KEYS) {
		if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
		const parsed = preferenceShape[key].safeParse(record[key]);
		if (parsed.success) result[key] = parsed.data;
	}
	return result as UserPreferences;
}

/** Picks the synced keys out of a full settings object. */
export function pickSyncedPreferences(settings: SyncedPreferences): SyncedPreferences {
	return {
		proactiveCheckInsEnabled: settings.proactiveCheckInsEnabled,
		proactiveCheckInFrequency: settings.proactiveCheckInFrequency,
		proactiveCheckInTime: settings.proactiveCheckInTime,
		localEmergencyNumber: settings.localEmergencyNumber,
		onboardingCompleted: settings.onboardingCompleted
	};
}

export interface MergePreferencesInput {
	/** Current values on this device (parsed localStorage, defaults filled in). */
	local: SyncedPreferences;
	/** The server's `preferences` object; validated here, invalid entries are dropped. */
	server: unknown;
	/** Synced keys the user changed on this device. */
	dirty: Iterable<SyncedPreferenceKey>;
	/** Writes that previously failed to reach the server. */
	pending: UserPreferences;
}

export interface MergePreferencesResult {
	effective: SyncedPreferences;
	toPush: UserPreferences;
}

/**
 * Pure merge of device and server preferences. Per key, in order:
 * 1. a key in `pending` wins over the server and is pushed;
 * 2. otherwise a key present on the server wins (including `localEmergencyNumber: ''`);
 * 3. a key absent from the server is pushed from local only if it is in `dirty`.
 * Parse-time defaults are never pushed.
 */
export function mergePreferences({
	local,
	server,
	dirty,
	pending
}: MergePreferencesInput): MergePreferencesResult {
	const serverPrefs = sanitizePreferences(server);
	const pendingPrefs = sanitizePreferences(pending);
	const dirtyKeys = new Set(dirty);
	const effective: Record<string, unknown> = { ...pickSyncedPreferences(local) };
	const toPush: Record<string, unknown> = {};

	for (const key of SYNCED_PREFERENCE_KEYS) {
		if (key in pendingPrefs) {
			effective[key] = pendingPrefs[key];
			toPush[key] = pendingPrefs[key];
		} else if (key in serverPrefs) {
			effective[key] = serverPrefs[key];
		} else if (dirtyKeys.has(key)) {
			toPush[key] = local[key];
		}
	}

	return {
		effective: effective as SyncedPreferences,
		toPush: toPush as UserPreferences
	};
}

/** Synced keys the user changed on this device (a per-device record, not a queue). */
export const SETTINGS_DIRTY_STORAGE_KEY = 'moonday_settings_dirty';
/** key → value for PATCHes that failed; replayed first on the next load. */
export const SETTINGS_PENDING_SYNC_STORAGE_KEY = 'moonday_settings_pending_sync';

/**
 * Pure: never throws. Returns `null` only when the key is missing from storage
 * (first run after upgrade, see `seedDirtyKeys`); malformed values parse as `[]`.
 */
export function parseDirtyKeys(raw: string | null): SyncedPreferenceKey[] | null {
	if (raw === null) return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return [];
	}
	if (!Array.isArray(parsed)) return [];
	return SYNCED_PREFERENCE_KEYS.filter((key) => parsed.includes(key));
}

/** Pure: never throws. Unknown keys and invalid values are dropped. */
export function parsePendingSync(raw: string | null): UserPreferences {
	if (!raw) return {};
	try {
		return sanitizePreferences(JSON.parse(raw));
	} catch {
		return {};
	}
}

/**
 * The synced keys whose local value differs from the parse-time default. Used once,
 * when `moonday_settings_dirty` does not exist yet, so values set before server sync
 * existed are pushed to the server exactly once.
 */
export function seedDirtyKeys(local: SyncedPreferences): SyncedPreferenceKey[] {
	return SYNCED_PREFERENCE_KEYS.filter((key) => local[key] !== DEFAULT_SETTINGS[key]);
}

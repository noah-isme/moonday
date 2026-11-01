import { eq } from 'drizzle-orm';
import { db } from '../client';
import { userProfiles, users } from '../schema';
import { sanitizePreferences, type UserPreferences } from '../../../settings/preferences';

/**
 * The single local user and profile, created on first use. The only place the
 * default seed values live; `/settings` and `/api/settings` both go through it.
 */
export async function getOrCreateDefaultUserProfile() {
	let [user] = await db.select().from(users).limit(1);
	if (!user) {
		[user] = await db.insert(users).values({ displayName: 'Noah' }).returning();
	}

	let [profile] = await db.select().from(userProfiles).where(eq(userProfiles.id, user.id));
	if (!profile) {
		[profile] = await db
			.insert(userProfiles)
			.values({
				id: user.id,
				name: 'Noah',
				bio: 'Senior Software Architect',
				occupation: 'Software Architect',
				communicationStyle: {
					formality: 'To-the-point',
					tone: 'Straightforward',
					sarcasmLevel: 'none'
				}
			})
			.onConflictDoNothing({ target: userProfiles.id })
			.returning();
		// A concurrent request created it first.
		if (!profile) {
			[profile] = await db.select().from(userProfiles).where(eq(userProfiles.id, user.id));
		}
	}

	return { user, profile };
}

/** The stored synced preferences; unknown keys and invalid values are dropped. */
export async function getPreferences(userId: string): Promise<UserPreferences> {
	const [row] = await db
		.select({ preferences: userProfiles.preferences })
		.from(userProfiles)
		.where(eq(userProfiles.id, userId))
		.limit(1);
	return sanitizePreferences(row?.preferences ?? {});
}

/**
 * Merges an already-validated partial object into the stored preferences in a
 * single transaction (read, merge in TS, one update). Returns the merged object,
 * or `null` when the profile does not exist.
 */
export async function updatePreferences(
	userId: string,
	patch: UserPreferences
): Promise<UserPreferences | null> {
	return db.transaction(async (tx) => {
		const [row] = await tx
			.select({ preferences: userProfiles.preferences })
			.from(userProfiles)
			.where(eq(userProfiles.id, userId))
			.for('update')
			.limit(1);
		if (!row) return null;

		const merged = sanitizePreferences({ ...sanitizePreferences(row.preferences), ...patch });
		await tx.update(userProfiles).set({ preferences: merged }).where(eq(userProfiles.id, userId));
		return merged;
	});
}

/** Resets the stored preferences to `{}`. */
export async function resetPreferences(userId: string): Promise<void> {
	await db.update(userProfiles).set({ preferences: {} }).where(eq(userProfiles.id, userId));
}

import { db } from '$lib/server/db';
import { users, characterProfiles } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';

/**
 * Shared identity/profile resolution for every Moonday client (web, terminal, ...).
 * The web chat route and the terminal client both resolve the same local user and
 * character set, so conversations stay interchangeable across clients.
 */
export async function getCharacterProfile(characterId?: string) {
	const isUUID = (str: string) =>
		/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);

	let profile;
	if (characterId && isUUID(characterId)) {
		[profile] = await db
			.select()
			.from(characterProfiles)
			.where(eq(characterProfiles.id, characterId))
			.limit(1);
	}

	if (!profile) {
		const toneToFind = characterId && !isUUID(characterId) ? characterId : 'friendly';
		[profile] = await db
			.select()
			.from(characterProfiles)
			.where(eq(characterProfiles.tone, toneToFind))
			.limit(1);
	}

	if (!profile) {
		// Try finding the default
		[profile] = await db
			.select()
			.from(characterProfiles)
			.where(eq(characterProfiles.isDefault, true))
			.limit(1);
	}

	if (!profile) {
		// Fallback to inserting/seeding defaults, using valid column types
		const defaults = [
			{
				name: 'Friendly MOONDAY',
				description: 'Warm, reflective, gently witty, practical, emotionally aware.',
				tone: 'friendly',
				traits: {
					warmth: 9,
					humor: 6,
					honesty: 8,
					formality: 3,
					sarcasm: 2,
					moralDirectness: 5
				},
				exampleDialogues: [
					'User: Aku sedih hari ini.',
					'MOONDAY: Ceritakan apa yang terjadi, aku di sini mendengarkan.'
				],
				temperature: 0.7,
				systemPrompt:
					"You lean on active listening and emotional warmth. Be supportive, calm, and reflect the user's feelings gently.",
				isDefault: true
			},
			{
				name: 'Sarcastic MOONDAY',
				description:
					'Brutally honest, highly analytical, sharp-tongued, and roasts user flaws without corporate sugarcoating. Never mean just to be toxic, but communicates brutal truth with wit and Gen Z sarcasm.',
				tone: 'sarcastic',
				traits: {
					warmth: 4,
					humor: 9,
					honesty: 8,
					formality: 2,
					sarcasm: 9,
					moralDirectness: 4
				},
				exampleDialogues: [
					'User: Aku baru saja menumpahkan kopi ke laptopku.',
					'MOONDAY: Luar biasa. Sebuah cara jenius untuk membersihkan debu di keyboard.'
				],
				temperature: 0.8,
				systemPrompt:
					'Use friendly sarcasm and dry humor. Be brief, slightly cynical but supportive in the end.',
				isDefault: false
			},
			{
				name: 'Calm MOONDAY',
				description: 'Deeply calm, meditative, quiet, and grounded.',
				tone: 'calm',
				traits: {
					warmth: 7,
					humor: 2,
					honesty: 8,
					formality: 5,
					sarcasm: 1,
					moralDirectness: 3
				},
				exampleDialogues: [
					'User: Aku sangat cemas tentang presentasi besok.',
					'MOONDAY: Tarik napas dalam-dalam. Mari kita bagi persiapanmu menjadi langkah-langkah kecil.'
				],
				temperature: 0.5,
				systemPrompt:
					'Speak slowly, calmly, and keep responses peaceful and minimal. Focus on breathing and gentle queries.',
				isDefault: false
			}
		];

		for (const d of defaults) {
			const [existing] = await db
				.select()
				.from(characterProfiles)
				.where(eq(characterProfiles.tone, d.tone))
				.limit(1);
			if (!existing) {
				await db.insert(characterProfiles).values(d);
			}
		}

		const toneToFind = characterId && !isUUID(characterId) ? characterId : 'friendly';
		[profile] = await db
			.select()
			.from(characterProfiles)
			.where(eq(characterProfiles.tone, toneToFind))
			.limit(1);

		if (!profile) {
			[profile] = await db
				.select()
				.from(characterProfiles)
				.where(eq(characterProfiles.isDefault, true))
				.limit(1);
		}
	}

	return profile;
}

export async function getOrCreateDefaultUser() {
	let [user] = await db.select().from(users).limit(1);
	if (!user) {
		const [newUser] = await db
			.insert(users)
			.values({
				displayName: 'Local User'
			})
			.returning();
		user = newUser;
	}
	return user;
}

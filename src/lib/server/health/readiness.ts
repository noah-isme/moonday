export const DATABASE_READINESS_TIMEOUT_MS = 2_000;

export type DatabaseReadinessProbe = () => Promise<unknown>;

async function defaultDatabaseReadinessProbe(): Promise<void> {
	const [{ db }, { sql }] = await Promise.all([import('../db'), import('drizzle-orm')]);
	await db.execute(sql`select 1`);
}

/**
 * Run a cheap database probe with a hard upper bound for the HTTP request.
 * The probe is injectable so this boundary can be tested without PostgreSQL.
 */
export async function checkDatabaseReadiness(
	probe: DatabaseReadinessProbe = defaultDatabaseReadinessProbe,
	timeoutMs = DATABASE_READINESS_TIMEOUT_MS
): Promise<boolean> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const probeResult = Promise.resolve().then(probe);
		const timeoutResult = new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error('Database readiness probe timed out.')), timeoutMs);
		});
		await Promise.race([probeResult, timeoutResult]);
		return true;
	} catch {
		return false;
	} finally {
		if (timer) clearTimeout(timer);
	}
}

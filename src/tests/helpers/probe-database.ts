import { env } from '$env/dynamic/private';
import postgres from 'postgres';

/**
 * Cheap connectivity check against DATABASE_URL.
 *
 * Deliberately does not import the app's db client, which runs migrations on
 * import and would defeat the point of a lightweight availability probe.
 */
export async function probeDatabase(): Promise<boolean> {
	const url = env.DATABASE_URL || process.env.DATABASE_URL;
	if (!url) return false;

	const sql = postgres(url, { max: 1, connect_timeout: 3, onnotice: () => {} });
	try {
		await sql`select 1`;
		return true;
	} catch {
		return false;
	} finally {
		await sql.end({ timeout: 1 }).catch(() => {});
	}
}

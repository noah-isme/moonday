import { env } from '$env/dynamic/private';
import postgres from 'postgres';
import { isPgliteUrl, pgliteTarget } from '../../lib/server/db/db-guard';
import { isPgliteDirLocked } from '../../lib/server/db/connect';

/**
 * Cheap availability check against DATABASE_URL.
 *
 * Deliberately does not import the app's db client, so probing never opens or
 * migrates a database. For Postgres it runs `select 1`. For PGlite there is no
 * server to reach: an in-memory database is always available, and a file-backed
 * directory is available unless another process holds its lock.
 */
export async function probeDatabase(): Promise<boolean> {
	const url = env.DATABASE_URL || process.env.DATABASE_URL;
	if (!url) return false;

	if (isPgliteUrl(url)) {
		try {
			const target = pgliteTarget(url);
			return target.memory || !isPgliteDirLocked(target.dataDir);
		} catch {
			// An unusable data directory (empty, the working directory or an ancestor).
			return false;
		}
	}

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

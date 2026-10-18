import { defineConfig } from 'drizzle-kit';
import { isPgliteUrl } from './src/lib/server/db/db-guard';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');

export default defineConfig({
	schema: './src/lib/server/db/schema.ts',
	out: './src/lib/server/db/migrations',
	dialect: 'postgresql',
	// `generate` needs no database. `push` and `studio` need Postgres: drizzle-kit cannot load
	// the pgvector extension into PGlite, so for `pglite:` URLs credentials are omitted and
	// drizzle-kit fails with its own "credentials required" error instead of hanging.
	...(isPgliteUrl(url) ? {} : { dbCredentials: { url } }),
	verbose: true,
	strict: true
});

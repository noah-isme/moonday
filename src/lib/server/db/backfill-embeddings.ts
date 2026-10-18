import '../../../cli/env-shim';

const { backfillMissingMemoryEmbeddings } = await import('../memory/backfill');
const { closeDatabase } = await import('./client');

function parseLimit(argv: string[]): number {
	const index = argv.findIndex((value) => value === '--limit' || value.startsWith('--limit='));
	if (index === -1) return 100;
	const raw = argv[index].includes('=') ? argv[index].split('=', 2)[1] : argv[index + 1];
	const limit = Number(raw);
	if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10_000) {
		throw new Error('Usage: bun run db:backfill-embeddings [--limit <1-10000>]');
	}
	return limit;
}

try {
	const result = await backfillMissingMemoryEmbeddings(parseLimit(process.argv.slice(2)));
	console.log(
		`Embedding backfill complete: ${result.embedded}/${result.scanned} embedded, ${result.failed} failed.`
	);
} finally {
	await closeDatabase();
}

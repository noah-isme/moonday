# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Read AGENTS.md first

`AGENTS.md` (~1300 lines) is the authoritative project specification: product principles, the intended
database schema, the AI provider abstraction, and explicit scope boundaries. This file does not
duplicate it. The rules most likely to be violated by accident:

- **Do not build MOONDAY as a generic chatbot.** It is a personal emotional navigator. It must never
  claim to diagnose mental health conditions or to replace therapy, counseling, or medical support.
- **Use Drizzle for schema, migrations, and queries. Do not use Prisma.** Avoid raw SQL except for
  pgvector operations or advanced search. Keep all database access inside `src/lib/server/db/`.
- **Out of scope for v0.1**, per AGENTS.md: mobile/desktop apps, 3D avatar, Deepgram, ElevenLabs,
  marketplace, multi-user billing, OAuth, calendar/email integrations, fine-tuning, and
  production-grade therapy workflows.

## Commands

```sh
bun run dev            # dev server on http://localhost:5180 (port set in vite.config.ts, not 5173)
bun run build          # production build
bun run start          # serve the production build on loopback:3000 by default
bun run preview        # serve the production build
bun run check          # svelte-check (also runs svelte-kit sync)
bun run lint           # prettier --check + eslint
bun run format         # prettier --write
```

Testing:

```sh
bun run test           # all unit tests, single pass (vitest run)
bun run test:unit      # vitest in watch mode
bunx vitest run src/tests/<name>.test.ts   # a single test file
bun run test:e2e       # Playwright
bun run test:e2e:update                    # rewrite visual snapshots
```

Database and services:

```sh
bun run db:up / db:down     # optional Docker Postgres (docker-compose.postgres.yml); not needed for PGlite
bun run db:migrate          # bun src/lib/server/db/migrate.ts, both drivers; MIGRATION_DATABASE_URL wins over DATABASE_URL
bun run db:generate         # generate a migration from schema changes
bun run db:push             # push schema directly (dev); Postgres only, not PGlite
bun run db:studio           # Drizzle Studio; Postgres only, not PGlite
bun run db:seed             # src/lib/server/db/seed.ts
bun run db:reset            # TRUNCATE ... CASCADE on all tables — does not drop the database
bun run db:report           # response feedback and per-provider usage; read-only on Postgres, but on PGlite it opens (and migrates) the data directory
bun run db:report -- --days=90   # defaults to the last 30 days
bun run search:up / search:down   # SearXNG
bun run tts:up / tts:up:gpu / tts:down / tts:logs   # Kokoro TTS
```

## Architecture

### AI provider routing

`src/lib/server/ai/router.ts` maps a task type to a provider and model. Providers live in
`src/lib/server/ai/providers/`: `claude`, `deepseek`, `groq`, `kiwi`.

Task types: `daily_chat`, `memory_extract`, `reflection_deep`, `emotional_reason`, `fallback`.
Defaults send `daily_chat` / `memory_extract` / `fallback` to the configured
default, which is `groq / openai/gpt-oss-20b` in the checked-in example. Deeper
`reflection_deep` / `emotional_reason` tasks prefer the configured Claude model
when Claude is available, then use the explicit fallback order.

`getProviderForTask()` overrides the configured provider when its API key is missing, falling back in
the order `groq → kiwi → deepseek → claude`. This means the provider actually used at runtime often
differs from the routing table, depending on which keys are set.

### Database

Drizzle, wired up in `src/lib/server/db/client.ts` through the connection factory in
`src/lib/server/db/connect.ts`. The driver is chosen by the `DATABASE_URL` scheme: `postgres:` uses
`postgres-js`; `pglite:<path>` (default `pglite:./.pglite/dev`) or `pglite:memory` uses embedded
PGlite with pgvector, so local development needs no Docker. Only one process may open a PGlite
directory at a time, enforced by a sibling `.lock` file (`.pglite/dev.lock`). Stop `bun run dev`
before running `db:seed`, `db:reset`, `db:report`, or the terminal client against the same directory.
`db:push` and `db:studio` work on Postgres only.

To migrate Postgres, use the explicit `bun run db:migrate` command locally (it runs
`src/lib/server/db/migrate.ts` for both drivers and checks `MIGRATION_DATABASE_URL` before
`DATABASE_URL`, so pass `MIGRATION_DATABASE_URL=` explicitly when switching databases) or
`bun run db:migrate:runtime` during the reviewed staging deployment.
This keeps migration failures visible at the deployment boundary and prevents every server import
from attempting a schema change.

Runtime startup still never applies migrations to a Postgres database. The one exception is PGlite
(`pglite:<path>` or `pglite:memory`): the connection factory applies pending migrations on open
because the instance is a per-developer local file or memory with no deployment boundary; set
`MOONDAY_PGLITE_AUTO_MIGRATE=0` to opt out.

Tables in `schema.ts`: `users`, `user_profiles`, `character_profiles`, `conversations`, `messages`,
`mood_logs`, `memories`, `memory_embeddings`, `daily_reflections`, `ai_provider_logs`.

Migrations live in `src/lib/server/db/migrations/` (the `out` path in `drizzle.config.ts`). The
top-level `drizzle/` directory holds only an initial snapshot and is not the configured output.

Per-entity query modules are in `src/lib/server/db/queries/`.

### Memory and embeddings

`src/lib/server/ai/embeddings.ts` runs `Xenova/all-MiniLM-L6-v2` in-process through the pinned
`@huggingface/transformers` package, producing the 384-dimension vectors
(`EMBEDDING_DIMENSION` in `schema.ts`) stored in the pgvector `embedding` column.

This dependency is **server-only** and must stay that way — it pulls in the ONNX runtime, and
importing it from client-reachable code would ship that to the browser.

`src/lib/server/memory/` is `extract` / `rank` / `retrieve` / `save`. Retrieval prefers vector
similarity with a threshold (default `0.5`) and falls back to deterministic lexical ranking when
the local embedding runtime is unavailable. Embeddings are optional for metadata-only memories;
`bun run db:backfill-embeddings` performs explicit indexing later.

### Server modules

Each of these is small and single-purpose; the directory names are broader than their contents:

- `conversations/summary.ts`, `continuity/daily.ts`, `journal/weekly.ts`
- `emotion/classify.ts` — emotion label and mood score for a message
- `emotion/summarize.ts` / `narrative.ts` — deterministic weekly emotion summary and narrative (`/api/journal/weekly`)
- `context/url-preview.ts` — link previews
- `prompts/` — `compiler.ts`, `co-viewer.ts`, `index.ts`
- `tools/browser.ts` — web search via SearXNG, Tavily, or Brave
- `rateLimiter.ts`
- `db/encryption.ts` — node `crypto` with `ENCRYPTION_KEY` from the shared runtime configuration adapter; server-side only

### Client

Svelte 5 runes throughout. Stores in `src/lib/stores/` (`.svelte.ts`): `character`, `chat`, `memory`,
`mood`, `settings`, `ui`, `voice`. Also `src/lib/voice/` (`speechRecognition.ts`,
`speechSynthesis.ts`), `src/lib/journal/trends.ts`, and `src/lib/types/` (`co-viewer`, `feedback`,
`multimodal`).

Routes: `/`, `/chat`, `/journal`, `/memories`, `/settings`, with endpoints under `src/routes/api/`.
Only `/settings` has a server `load`; every other route fetches from the client after mount.

Chat responses stream as SSE from `src/routes/api/chat/+server.ts`. In `chat.svelte.ts`, send, edit
and reroll share **one** private streaming helper, `streamAssistantReply()` (with `chatRequestBody()`
for the common request fields); token handling changes go there. Each flow keeps its own `fetch` and
`catch` so error copy stays flow-specific.

The `/chat` and `/settings` pages are thin shells over components in `src/lib/components/chat/` and
`src/lib/components/settings/`; scroll and voice-playback logic live in `src/lib/chat/*.svelte.ts`.
Synced check-in preferences (five keys, in `user_profiles.preferences`) go through `/api/settings`;
localStorage is a cache, with dirty/pending tracking in `src/lib/settings/preferences.ts`.

## Testing notes

Vitest is configured inside `vite.config.ts` as a single project named `server`, `environment: 'node'`,
including `src/**/*.{test,spec}.{js,ts}` and excluding `*.svelte.{test,spec}.*`.

- `expect: { requireAssertions: true }` — a test that asserts nothing fails.
- Many suites need a reachable Postgres. With the database down, roughly a third of the test files
  fail with `ECONNREFUSED`; this is environmental, not a code regression. Check against a running
  database before concluding anything is broken.

Playwright runs two projects, `chromium` and `mobile-chrome`, with snapshots in
`e2e/visual.spec.ts-snapshots/`. Two things to know:

- `PLAYWRIGHT_PORT` defaults to **5180**, the same port as `bun run dev`, and `reuseExistingServer` is
  on outside CI — so an already-running dev server will be used instead of a fresh one.
- `README.md` embeds `e2e/visual.spec.ts-snapshots/chat-page-chromium-linux.png`, so
  `bun run test:e2e:update` can rewrite an image the README depends on.

## Environment

`.env.example` is the reference. `DATABASE_URL` is required — `client.ts` throws without it. Provider
keys are all optional individually, but the router needs at least one of `DEEPSEEK_API_KEY`,
`ANTHROPIC_API_KEY`, `GROQ_API_KEY`, or `KIWI_API_KEY`. `ENCRYPTION_KEY`, `TAVILY_API_KEY`,
`BRAVE_SEARCH_API_KEY`, `SEARXNG_BASE_URL`, and the `KOKORO_TTS_*` values gate optional features.

## Further reading

`docs/local-postgres.md`, `docs/local-kokoro-tts.md`, `docs/product-backlog.md`,
`docs/thoughtful-co-viewer.md`.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:

- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).

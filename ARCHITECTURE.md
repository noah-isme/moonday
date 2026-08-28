# MOONDAY Architecture

**Status:** Living description of the implemented system

## System context

MOONDAY is a SvelteKit application with server routes and a PostgreSQL database. The browser owns presentation, local UI state, and optional speech APIs. The shared application core owns conversation semantics, provider routing, memory handling, persistence, context budgeting, errors, and capability policy. SvelteKit primarily owns HTTP transport and web-only request variants.

```text
Browser (Svelte pages, stores, voice)
                |
                | HTTP / streaming responses
                v
SvelteKit transport adapters
        |                  |
        | ordinary chat   | web-only variants
        v                  v
Conversation engine     edit/reroll/multimodal/search
        |                  |
        +--------+---------+
                 v
        Capability policy → AI router → PostgreSQL + pgvector
```

The terminal client is a second interface over the same core, not a separate
assistant:

```text
Terminal (src/cli, Bun)
        |
        v
Chat application layer (src/lib/server/chat)
        |        turn pipeline, shared user/character profiles
        v
Conversation engine + capability policy → AI router → PostgreSQL + pgvector
```

- `src/lib/server/chat/turn.ts` runs one client-agnostic chat turn (persist,
  classify, recall memories, compile prompt, route, stream, persist, suggest
  memories) and yields structured events each client renders in its own idiom.
- `src/lib/server/chat/profiles.ts` resolves the local user and character
  profiles for both the web route and the CLI.
- `src/lib/server/capabilities/` is the deny-by-default policy boundary. Tool
  requests are rejected unless the trusted caller explicitly supplies the
  required capabilities.
- `src/cli/` contains only terminal concerns: argument parsing, the REPL,
  stdin/file context collection, stdout streaming, and process lifecycle.
- Ordinary chat has no shell, arbitrary filesystem, browser, tool, or
  device-control capabilities. Piped stdin and `--file` are explicit,
  transient, untrusted context — never persisted, never fed to memory
  extraction. See ADR 0005 and ADR 0006.

## Runtime boundaries

### Client

- `src/routes/` contains Home, Chat, Journal, Memories, and Settings pages.
- `src/lib/components/` contains the moon avatar, conversation UI, mood check-in, selectors, dialogs, and context composers.
- `src/lib/stores/` contains Svelte 5 reactive state for chat, character, memory, mood, settings, UI, and voice.
- `src/lib/voice/` wraps the Web Speech recognition and synthesis APIs.
- Client code never receives provider API keys or imports server-only modules.

### SvelteKit server

- `src/routes/api/` exposes chat, conversation, mood, memory, reflection, journal, feedback, speech, transcription, and context-preview endpoints.
- Ordinary `/api/chat` requests adapt the shared conversation engine to SSE or
  JSON. Edit, reroll, multimodal, co-viewer, and explicit web-search requests
  remain web-only variants at this boundary.
- `src/lib/server/ai/` defines shared chat types, provider adapters, routing, retry/fallback behavior, and local embeddings.
- `src/lib/server/config/` parses a framework-neutral configuration snapshot;
  only `config/runtime.ts` knows SvelteKit's private environment adapter.
- `src/lib/server/prompts/` compiles the stable MOONDAY safety/persona prompt with character and per-request context.
- `src/lib/server/emotion/` performs constrained, non-diagnostic classification.
- `src/lib/server/memory/` extracts, ranks, saves, and retrieves conservative long-term memories.
- `src/lib/server/conversations/`, `continuity/`, and `journal/` derive summaries, titles, daily continuity, and weekly reflections.
- `src/lib/server/db/` is the only persistence boundary and contains schema, migrations, queries, encryption helpers, seed/reset/report tooling.

### External dependencies

- PostgreSQL with the pgvector extension is the durable store. Local development
  uses the Docker Compose service; staging uses a fresh managed PostgreSQL
  database with TLS and operator-controlled backups.
- DeepSeek, Anthropic Claude, Groq, and Kiwi are available through one AI interface; configured availability determines fallback.
- Hugging Face Transformers `Xenova/all-MiniLM-L6-v2` runs the current
  embedding path locally. If local inference is unavailable, metadata-only
  memories remain usable through deterministic lexical retrieval; vector rows
  can be restored explicitly with `bun run db:backfill-embeddings`.
- Browser Web Speech APIs provide the default voice experience.
- Kokoro can provide optional local text-to-speech through a separate Docker service.
- SearXNG or configured search APIs can support explicit, web-authorized web
  search actions; ordinary terminal chat cannot invoke them.

## Core request flow

For an ordinary `POST /api/chat` or CLI turn, the shared conversation engine
performs the following logical sequence:

1. Validate and rate-limit the request.
2. Find or create the local user, character, and conversation.
3. Persist the user message. Any stdin/file/link/media context remains model-only
   and is never copied into that row.
4. Classify emotional tone using constrained labels.
5. Retrieve a limited set of relevant, non-sensitive memories.
6. Compile the MOONDAY safety prompt, character style, conversation summary, recent messages, and explicit context.
7. Route generation through the provider abstraction and stream when requested.
8. Persist the assistant response and provider metadata.
9. Generate a title or refresh the conversation summary when appropriate.
10. Extract review-first memory suggestions only when permitted; supplied
    transient context is excluded.

Cancellation is explicit: after the user row exists, it remains; a partial
assistant response and its provider log are discarded. The assistant row and
provider log are written together only after successful provider completion. A
race after that transaction can leave a complete assistant response even when
the transport receives no terminal event.

Failures returned to the browser use structured, non-sensitive errors. Provider fallback is limited to retryable availability failures.

## Data model

The Drizzle schema in `src/lib/server/db/schema.ts` is authoritative. Its main aggregates are:

- **Identity and preferences:** `users`, `user_profiles`, `character_profiles`.
- **Conversation:** `conversations`, `messages`.
- **Reflection:** `mood_logs`, `daily_reflections`, `weekly_reflections`.
- **Memory:** `memories`, `memory_embeddings`.
- **Operations and quality:** `ai_provider_logs`, `response_feedback`.

Foreign keys use cascade or set-null behavior according to ownership. Conversation messages and memory content use the encrypted text type when `ENCRYPTION_KEY` is configured. Embeddings are 384-dimensional by default and must remain aligned with the selected embedding model.

## State and ownership rules

- PostgreSQL is the durable source of truth for user content.
- Svelte stores are client-side projections and interaction state, not authoritative persistence.
- The shared conversation engine orchestrates ordinary turns; SvelteKit route
  handlers adapt transport and retain only web-specific variants. Reusable
  provider, prompt, memory, emotion, and database logic stays under
  `src/lib/server/`.
- AI calls never originate directly from page components or route-specific provider code.
- Shared media is transient by default and must not silently become long-term memory.

## Security and privacy posture

- Environment secrets are accessed only through server code.
- Message and memory columns support application-level encryption.
- Sensitive memories are excluded from automatic ordinary-chat recall.
- URL access requires explicit user action and server-side validation.
- Normal logs should contain provider metadata and operational outcomes, not full private messages.
- The terminal's normal chat execution context sets shell, filesystem, browser,
  tools, and device-control capabilities to `false`. Input sources are tracked
  separately and are always marked untrusted.
- The current single-local-user model is not safe for public exposure without authentication and tenant isolation.

## Testing and verification

- Vitest covers domain logic, provider routing/streaming, routes, database behavior, memory, emotion, voice, reflections, and security cases.
- Playwright covers responsive layout and visual snapshots.
- `bun run check`, `bun run lint`, `bun run test`, and `bun run test:e2e` are the primary gates (`bun run test` invokes Vitest; bare `bun test` invokes Bun's unrelated native test runner).
- Database tests require a reachable PostgreSQL instance and current migrations.

## Deployment shape

The supported deployment shapes are local development and private staging. Bun
1.3.5 is the pinned package-manager/runtime target; application code remains
reasonably Node-compatible, but the staging service is deliberately run with
Bun under systemd. Optional PostgreSQL, SearXNG, and Kokoro services are
defined in Docker Compose files for local use.

The web process uses `@sveltejs/adapter-node`. `bun run start` loads the
generated server through `server.mjs`, which defaults `HOST` to `127.0.0.1`
and `PORT` to `3000`; `src/hooks.server.ts` also rejects non-loopback
requests. In staging, Tailscale Serve is the private ingress to that
loopback-bound process. Funnel, public reverse proxies, and public application
ports are not part of the supported shape.

```text
tailnet client
      |
      v
Tailscale Serve (private; no Funnel)
      |
      v
127.0.0.1:3000  -- systemd / Bun 1.3.5 --  managed PostgreSQL + pgvector
```

Staging uses a fresh database and separate runtime and migration credentials.
The runtime account serves application queries; the migration account is used
only by the explicit deployment migration step. Database TLS, backups, and a
recorded backup reference are deployment prerequisites.

The health contract is intentionally small:

- `GET /api/health/live` returns `200` when the process is serving. It does not
  contact PostgreSQL or an AI provider.
- `GET /api/health/ready` returns `200` only after a bounded database check;
  configuration or database failures return a generic `503` without provider
  details or secrets.

Staging releases are selected by a manual GitHub Actions workflow using a full
commit SHA that is reachable from `main`. The protected `staging` environment
may hold deployment metadata and SSH/Tailscale access material, but provider
keys, database URLs, encryption keys, and other application secrets remain on
the VPS. Releases are switched through an atomic `current` symlink, retain
the previous three versions, and can be rolled back without down migrations.

See the [private VPS staging runbook](docs/deployment/vps-staging.md) and
[ADR 0007](docs/adr/0007-private-vps-staging.md) for the operator contract.
This remains a private staging shape: the single-local-user model is not safe
for public exposure without authentication and tenant isolation.

## Architectural constraints

See the accepted decisions in [docs/adr](docs/adr/README.md). Any change that introduces a separate backend, bypasses the provider abstraction, changes memory consent semantics, or makes the app multi-user should begin with a new ADR.

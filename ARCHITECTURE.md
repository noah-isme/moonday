# MOONDAY Architecture

**Status:** Living description of the implemented system

## System context

MOONDAY is a SvelteKit application with server routes and a PostgreSQL database. The browser owns presentation, local UI state, and optional speech APIs. SvelteKit server code owns provider credentials, prompts, emotional analysis, memory handling, persistence, rate limiting, and external-content fetching.

```text
Browser (Svelte pages, stores, voice)
                |
                | HTTP / streaming responses
                v
SvelteKit routes and API handlers
        |               |               |
        v               v               v
Domain services     AI router       Context tools
(memory, emotion,   (provider       (URL preview,
continuity, prompt) adapters)        speech bridge)
        |               |
        +-------+-------+
                v
      PostgreSQL + pgvector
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
Domain services + AI router  →  PostgreSQL + pgvector
```

- `src/lib/server/chat/turn.ts` runs one client-agnostic chat turn (persist,
  classify, recall memories, compile prompt, route, stream, persist, suggest
  memories) and yields structured events each client renders in its own idiom.
- `src/lib/server/chat/profiles.ts` resolves the local user and character
  profiles for both the web route and the CLI.
- `src/cli/` contains only terminal concerns: argument parsing, the REPL,
  stdin/file context collection, stdout streaming, and process lifecycle.
- Chat mode is the only capability mode: no shell, no arbitrary filesystem
  access, no tools. Piped stdin and `--file` are transient, untrusted context —
  never persisted, never fed to memory extraction. See ADR 0005.

## Runtime boundaries

### Client

- `src/routes/` contains Home, Chat, Journal, Memories, and Settings pages.
- `src/lib/components/` contains the moon avatar, conversation UI, mood check-in, selectors, dialogs, and context composers.
- `src/lib/stores/` contains Svelte 5 reactive state for chat, character, memory, mood, settings, UI, and voice.
- `src/lib/voice/` wraps the Web Speech recognition and synthesis APIs.
- Client code never receives provider API keys or imports server-only modules.

### SvelteKit server

- `src/routes/api/` exposes chat, conversation, mood, memory, reflection, journal, feedback, speech, transcription, and context-preview endpoints.
- `src/lib/server/ai/` defines shared chat types, provider adapters, routing, retry/fallback behavior, and local embeddings.
- `src/lib/server/prompts/` compiles the stable MOONDAY safety/persona prompt with character and per-request context.
- `src/lib/server/emotion/` performs constrained, non-diagnostic classification.
- `src/lib/server/memory/` extracts, ranks, saves, and retrieves conservative long-term memories.
- `src/lib/server/conversations/`, `continuity/`, and `journal/` derive summaries, titles, daily continuity, and weekly reflections.
- `src/lib/server/db/` is the only persistence boundary and contains schema, migrations, queries, encryption helpers, seed/reset/report tooling.

### External dependencies

- PostgreSQL with the pgvector extension is the durable store.
- DeepSeek, Anthropic Claude, Groq, and Kiwi are available through one AI interface; configured availability determines fallback.
- Xenova `all-MiniLM-L6-v2` runs the current embedding path locally.
- Browser Web Speech APIs provide the default voice experience.
- Kokoro can provide optional local text-to-speech through a separate Docker service.
- SearXNG or configured search APIs can support explicit web-search actions.

## Core request flow

For `POST /api/chat`, the server performs the following logical sequence:

1. Validate and rate-limit the request.
2. Find or create the local user, character, and conversation.
3. Persist the user message unless the payload is intentionally transient.
4. Classify emotional tone using constrained labels.
5. Retrieve a limited set of relevant, non-sensitive memories.
6. Compile the MOONDAY safety prompt, character style, conversation summary, recent messages, and explicit context.
7. Route generation through the provider abstraction and stream when requested.
8. Persist the assistant response and provider metadata.
9. Generate a title or refresh the conversation summary when appropriate.
10. Extract and save only memories that pass conservative rules and user controls.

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
- Route handlers orchestrate; reusable provider, prompt, memory, emotion, and database logic stays under `src/lib/server/`.
- AI calls never originate directly from page components or route-specific provider code.
- Shared media is transient by default and must not silently become long-term memory.

## Security and privacy posture

- Environment secrets are accessed only through server code.
- Message and memory columns support application-level encryption.
- Sensitive memories are excluded from automatic ordinary-chat recall.
- URL access requires explicit user action and server-side validation.
- Normal logs should contain provider metadata and operational outcomes, not full private messages.
- The current single-local-user model is not safe for public exposure without authentication and tenant isolation.

## Testing and verification

- Vitest covers domain logic, provider routing/streaming, routes, database behavior, memory, emotion, voice, reflections, and security cases.
- Playwright covers responsive layout and visual snapshots.
- `bun run check`, `bun run lint`, `bun run test`, and `bun run test:e2e` are the primary gates.
- Database tests require a reachable PostgreSQL instance and current migrations.

## Deployment shape

The current supported shape is a private SvelteKit process plus PostgreSQL. Bun is the development package manager and runtime, while application code remains reasonably Node-compatible. Optional PostgreSQL, SearXNG, and Kokoro services are defined in Docker Compose files.

## Architectural constraints

See the accepted decisions in [docs/adr](docs/adr/README.md). Any change that introduces a separate backend, bypasses the provider abstraction, changes memory consent semantics, or makes the app multi-user should begin with a new ADR.

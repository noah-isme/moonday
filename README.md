# MOONDAY

**Mindful Optimist Onboard Navigator Developed Around You**

MOONDAY is a private AI daily companion that helps you reflect, organize thoughts, notice emotional patterns, and navigate everyday life with a little more clarity. It is designed to feel like a small moonlit copilot: warm, context-aware, practical, and occasionally witty—not a generic chatbot or a clinical mental-health tool.

It can remember meaningful, user-approved context; support mood check-ins and daily reflections; adapt its communication style; and respond in the user’s language. Over time, MOONDAY is intended to become a thoughtful co-viewer too: a private space to bring a post, Reel, screenshot, or online moment for a reaction, a reality check, or a gentle joke.

## Preview

![MOONDAY full-dark companion chat interface](e2e/visual.spec.ts-snapshots/chat-page-chromium-linux.png)

_A cinematic, full-dark reflection space with conversation history, companion context, mood-aware responses, and a focused composer._

## Guiding principles

- **Personal continuity:** conversations, memories, and reflections should help MOONDAY understand the user’s ongoing day and goals.
- **Privacy first:** personal context is handled deliberately; users should be able to review, edit, delete, or disable memories.
- **Emotionally aware, not clinical:** MOONDAY reflects possibilities and offers practical support. It does not diagnose or replace professional care.
- **User-controlled personality:** warmth, humor, directness, brevity, and language should match the user’s preference.
- **A thoughtful co-viewer, not surveillance:** users deliberately bring online content into chat; MOONDAY does not scrape feeds or monitor accounts.

## Current capabilities

- Persistent conversations and server-side chat
- Terminal client (`moonday`) over the same conversation core
- Character profiles and adjustable response preferences
- English/Indonesian response detection and selection
- Mood check-ins, daily reflection, and memory extraction/recall
- Response controls such as regenerate, shorter, more practical, and go deeper
- Browser-native voice input and text-to-speech
- Multiple AI providers behind a shared abstraction

## Terminal client

Moonday is the assistant; the terminal is just another interface to the same
core. Conversations started in the terminal appear in the web app and vice
versa.

```sh
bun run moonday                      # interactive conversation
bun run moonday "explain Linux namespaces"
journalctl -u api -n 100 | bun run moonday "find the likely failure"
bun run moonday --file ./server.go "explain this handler"
bun run moonday history              # list conversations
bun run moonday continue 82f1        # continue by id prefix
bun run moonday provider             # provider availability
bun run moonday model                # current model routing
bun run moonday doctor               # probe the configured provider/model
```

Interactive commands: `/help /new /history /continue /model /provider /doctor /memory /clear /exit`.

The CLI runs in **chat mode**: conversation only. Terminal access does not
imply shell permission — Moonday reads only explicitly supplied stdin or
`--file` context, never scans or explores the filesystem, runs commands, or
uses tools. Supplied data is untrusted, transient context (never saved, never
turned into memories, and never a permission grant). See [ADR 0005](docs/adr/0005-terminal-client-shared-core.md)
and [ADR 0006](docs/adr/0006-terminal-hardening-boundaries.md).

To put `moonday` on your PATH, run `bun link` in the project root.

## Technology

- SvelteKit + Svelte + Tailwind CSS
- Bun
- PostgreSQL + Drizzle ORM, with pgvector-ready memory storage (embedded PGlite for local development, no Docker needed)
- Web Speech API for initial voice support

## Local development

1. Create a local environment file from the project example and add your AI provider credentials. The example selects an embedded PGlite database (`DATABASE_URL="pglite:./.pglite/dev"`), so no Docker or separate database server is needed.
2. Install dependencies and start the app:

```sh
bun install
bun run dev
```

PGlite applies pending migrations automatically when it opens. `bun run db:seed` is optional and creates the initial character profiles; run it while the dev server is stopped, because only one process can open a PGlite data directory at a time.

The checked-in default route is Groq with `openai/gpt-oss-20b`. Override
`DEFAULT_AI_PROVIDER` and `DEFAULT_AI_MODEL` together when selecting another
provider. `bun run moonday doctor` checks the selected model without generating
content. Memory embeddings are best-effort: semantic search is used when the
local model is available, with deterministic lexical retrieval as a safe
fallback; `bun run db:backfill-embeddings` can populate missing vectors later.

For PGlite details, the optional Docker PostgreSQL setup, database reset, and `psql` instructions, see [Local database](docs/local-postgres.md).

MOONDAY can be installed as a desktop app from Chrome or Edge, shows a small offline page when the local server is not running, and can show optional in-app check-in reminders while it is open. See [Installable app and check-in reminders](docs/installable-app.md).

For a private Ubuntu staging VPS, use the [VPS staging deployment runbook](docs/deployment/vps-staging.md). It uses a loopback-bound Bun service behind Tailscale Serve, a fresh managed PostgreSQL database, and a manual full-SHA deployment workflow. It is not a public deployment: the current single-local-user data model still requires authentication and tenant isolation before internet exposure.

Useful checks:

```sh
bun run check
bun run test
bun run lint
```

## Product direction

MOONDAY is not intended to become a public character marketplace. Its focus is one person’s private, reliable companion experience: a small moon on the screen that listens, remembers what matters, and helps make the day easier to understand.

For planned work, see the [product backlog](docs/product-backlog.md) and the [Thoughtful Co-Viewer concept](docs/thoughtful-co-viewer.md).

## Project documentation

- [PRD](PRD.md) — why MOONDAY exists, its users, requirements, success criteria, and non-goals.
- [Architecture](ARCHITECTURE.md) — the implemented system, boundaries, data flow, and operational shape.
- [Architecture decisions](docs/adr/README.md) — durable technical and privacy constraints.
- [VPS staging runbook](docs/deployment/vps-staging.md) — private deployment, secrets, migration gates, smoke tests, and rollback.
- [Design](DESIGN.md) — interface behavior, visual language, content, motion, and accessibility.
- [Agent instructions](AGENTS.md) — how coding agents should work in this repository.
- [Roadmap](ROADMAP.md) — forward-looking product and engineering priorities.
- [TODO](TODO.md) — the short executable work queue.

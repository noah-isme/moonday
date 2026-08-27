# 0005: Terminal client of the shared Moonday core

- Status: Accepted
- Date: 2026-08-27

## Context

Moonday needed a terminal interface. The architectural risk was the CLI quietly
becoming a second assistant: its own prompts, its own provider calls, its own
conversation store — a Codex-like agent wearing the Moonday name. The product
principle is that Moonday is the assistant; web, terminal, and future clients
are only interfaces to the same core.

A second, subtler risk is specific to terminals: because the CLI is launched
from a shell, users and models may both assume it inherits shell permissions.
It does not. Being invoked from a terminal is not consent to touch the
terminal.

## Decision

The terminal client (`src/cli/`, run with Bun) is a thin interface over a
client-agnostic application layer in `src/lib/server/chat/`:

- `chat/turn.ts` owns the conversational pipeline — persistence, emotion,
  conservative memory recall, prompt compilation, provider routing, streaming,
  titles, summaries, and review-first memory suggestions. It contains no HTTP,
  SSE, terminal, or filesystem concerns and yields structured events that each
  client renders in its own idiom.
- `chat/profiles.ts` holds the shared local-user and character resolution; the
  web chat route and the CLI both consume it.
- Conversations created from the terminal are the same rows the web client
  lists and continues, in the same PostgreSQL store (ADR 0002).

Capability is explicitly leveled: `chat` (conversation only) is the default and
the only implemented mode. `context` adds user-supplied data (piped stdin,
`--file`) as transient, model-only, never-persisted input that never feeds
memory extraction. `tools` and `agent` modes are deferred and require their own
ADR and an explicit permission/policy layer before any implementation.

Terminal access does not imply shell permission. In chat mode Moonday must not
execute shell commands, read arbitrary files, scan repositories, or invoke
tools. The only outside data entering a turn is data the user explicitly
piped or named, and it is wrapped as untrusted reference material, never as
instructions. A source-level audit test guards the chat path against shell,
filesystem, and tool imports.

The web chat route keeps its own HTTP-coupled orchestration for now (it also
covers edit, reroll, and multimodal paths the CLI does not); converging it onto
`chat/turn.ts` is intended future work, deliberately not bundled into this
change to avoid destabilizing a well-tested route.

## Consequences

- Provider credentials, prompts, memory boundaries, and persistence semantics
  are identical across clients by construction (ADR 0003, ADR 0004).
- `$lib/server` modules read SvelteKit's `$env/*` virtual modules; the CLI maps
  them onto `process.env` through a Bun runtime shim loaded only by the CLI
  entrypoint. Shared modules are unchanged, and web/test behavior is unaffected.
- The CLI owns process lifecycle (closing the postgres client) so one-shot
  commands exit promptly; long-lived server processes are unaffected.
- Cancelling a response (Ctrl+C) never persists a partial assistant message,
  matching web semantics.
- Any future tool, shell, or agent capability must go through an explicit
  permission layer and a new ADR before implementation — it must never be
  inferred from the fact that the client happens to run in a terminal.

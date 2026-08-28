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
instructions. Source-level and behavioral policy tests guard the chat path
against shell, filesystem, browser, device-control, and tool access.

Ordinary plain-text web chat now drives `chat/turn.ts` through a small SSE/JSON
adapter. The web route retains dedicated HTTP-coupled orchestration only for
web-specific variants — edit, reroll, multimodal input, co-viewer behavior, and
explicit web search. Those variants must preserve the same persistence and
capability rules without turning the shared service into one giant transport
function.

## Consequences

- Provider credentials, prompts, memory boundaries, and persistence semantics
  are identical across clients by construction (ADR 0003, ADR 0004).
- Runtime configuration is parsed by the framework-neutral
  `src/lib/server/config/` module. SvelteKit is used only by
  `config/runtime.ts` to adapt `$env/dynamic/private`; the CLI's small Bun shim
  satisfies that single adapter boundary. Provider and core modules do not read
  `$env/*` directly.
- The CLI owns process lifecycle (closing the postgres client) so one-shot
  commands exit promptly; long-lived server processes are unaffected.
- Once a turn has inserted the user row, cancellation leaves that row in the
  conversation. No partial assistant text or provider log is persisted. The
  assistant row and its provider log commit together only after the provider
  stream completes. If cancellation races after that completion transaction,
  the complete assistant response may remain; it is never a partial response.
- Every request carries an immutable execution context. Ordinary CLI and web
  chat deny shell, filesystem, browser, tools, and device-control capabilities;
  explicit stdin and `--file` inputs are separate, untrusted, transient input
  channels. A tool name or prompt cannot elevate this policy.
- Any future tool, shell, or agent capability must go through an explicit
  permission layer and a new ADR before implementation — it must never be
  inferred from the fact that the client happens to run in a terminal.

The local web process is served by the explicit Node adapter and is loopback
only in this MVP. `config/runtime.ts` remains the one SvelteKit environment
adapter because SvelteKit's `.env` loading is not available to a plain Bun
process; the parser and all application consumers remain framework-neutral.

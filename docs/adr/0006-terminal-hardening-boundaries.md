# 0006: Terminal hardening boundaries

- Status: Accepted
- Date: 2026-08-27

## Context

The first terminal-client implementation correctly reused the chat service, but
several safeguards were implicit: provider defaults were partly duplicated,
the web route and ordinary CLI turn could drift, cancellation behavior was not
fully specified, and the absence of tool imports was doing too much security
work. The next feature planned for Moonday is tool/agent development, so these
boundaries need to be explicit before capabilities expand.

## Decision

### Configuration boundary

`src/lib/server/config/` parses one framework-neutral `MoondayConfig` snapshot.
It owns provider defaults, provider-specific models/base URLs, feature flags,
legacy model migrations, and validation of runtime model overrides. The
SvelteKit-specific adapter is limited to `config/runtime.ts`; the Bun CLI shim
exists only to satisfy that adapter outside SvelteKit.

The default local route is `groq / openai/gpt-oss-20b`. A retired Groq model in
an existing environment is migrated to that same-provider model with a visible
warning. Provider switching is never silent for an explicit `--provider` or
`--model` selection. Automatic fallback is limited to the configured, ordered
fallback policy and retryable provider availability failures.

`moonday doctor` calls a provider's model-catalog endpoint only; it does not
spend generation credits. The CLI is a thin renderer over the shared health
probe, and model availability is reported only when the provider actually
returns that model. The checked-in web runtime uses the Node adapter and a
loopback-only request guard. The `server.mjs` production wrapper defaults
`HOST` and `PORT` to `127.0.0.1` and `3000` before loading the generated server.

### Conversation boundary

Ordinary plain-text web and CLI turns use `chat/turn.ts`. Web transport adapts
its structured events to SSE or JSON. Edit, reroll, multimodal, co-viewer, and
explicit web-search behavior remains a web-only variant because it has
transport/UI concerns that do not belong in the ordinary turn service.

### Cancellation boundary

Once a submitted user message has been inserted, it remains in the
conversation. Provider cancellation propagates through an `AbortSignal`; a
partial assistant response is never persisted. The assistant message and
provider log are one completion transaction. Cancellation after that
transaction commits may leave the complete response, which is the only
assistant content allowed to survive an interrupted transport.

### Capability boundary

Every request carries an immutable `ExecutionContext`. Normal CLI and web chat
resolve to a deny-by-default policy for `shell`, `filesystem`, `browser`,
`tools`, and `deviceControl`. Explicit stdin and named-file context are separate
input-source flags, not filesystem capability. All external context is marked
untrusted. Tool execution checks both the general `tools` capability and the
specific capability required by the registered tool at the execution boundary.

No prompt, stdin content, model tool request, or tool name can elevate a
request. Adding shell, browser automation, device control, autonomous loops, or
agent mode requires a new policy decision and tests at this boundary.

### Context and diagnostics

Explicit context has a 100 KiB byte safety cap and a deterministic UTF-8
truncation path. The CLI also reserves model-window space for system prompt,
history, memory, and output using a conservative byte/token estimate. Source
sizes and truncation notes are visible; raw context is not logged. Provider and
CLI diagnostics redact credentials and authorization material before output.

The local embedding implementation is lazy and bounded during memory recall.
When inference or pgvector is unavailable, memory metadata is still saved and
deterministic lexical retrieval is used. Missing vector rows are repaired only
by the explicit embedding-backfill maintenance command.

## Consequences

- Ordinary conversation semantics have one application owner while web-only
  variants remain deliberately scoped.
- Ctrl+C and HTTP disconnects stop provider reads and avoid duplicate terminal
  events or partial persistence.
- Future tools have a mandatory enforcement point independent of the current
  import graph.
- Provider model availability remains a request-time concern unless a provider
  offers reliable discovery; the CLI does not fake an availability list.
- The single-local-user database remains private-only and still requires
  authentication and tenant isolation before public deployment.

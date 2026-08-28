# Terminal capability and transient context boundary

The terminal client creates a normal `chat` execution context through
`createCliChatExecutionContext`. Its capabilities are deliberately all false:

```ts
{
	 shell: false,
	 filesystem: false,
	 browser: false,
	 tools: false,
	 deviceControl: false
}
```

`stdin` and an explicitly named `--file` are separate input channels. Marking
one of those channels as present does not enable the general `filesystem`
capability. The input is reference data only and is always marked `untrusted`.
Prompt text and supplied context are never read by the policy constructor and
cannot grant capabilities.

Future tool or execution code must receive an `ExecutionContext` and call
`assertToolRequestAllowed` (or `assertCapabilitiesAllowed`) at its enforcement
boundary. A normal chat context therefore rejects tool, shell, filesystem,
browser, and device-control requests even if a model or supplied text asks for
them. Enabling a capability is an application-owned policy decision and is not
implemented by the terminal client.

## Context integration API

`gatherExplicitContext` remains the CLI adapter for reading only the requested
stdin/file inputs. It returns:

```ts
{
	text?: string;
	label: string;
	notes: readonly string[];
	metadata: TransientContextMetadata;
	executionContext: ExecutionContext;
}
```

`metadata` reports supplied/included bytes, a conservative token estimate,
whether truncation occurred, the budget used, and per-source accounting. The
CLI keeps the existing 100 KiB byte safety cap and applies a combined budget of
the smaller of that cap or the available model-context space. The default
budget assumes a 16,384-token model window, reserves 1,024 output tokens, and
reserves space for the system prompt, history, memories, and the current user
message. Callers that know a model's window can pass `ContextBudgetOptions` to
`prepareTransientContext` or `gatherExplicitContext`.

Truncation is deterministic, respects UTF-8 boundaries, appends a non-sensitive
marker, and emits a note such as `Context truncated: ... supplied, ...
included.` The raw stdin/file text is transient: it is not persisted, extracted
as memory, or used as a future permission grant.

The web process is also local-only for this MVP: `bun run start` defaults the
Node adapter to `127.0.0.1:3000`, and `src/hooks.server.ts` rejects non-loopback
clients. Explicitly changing `HOST` is an operator deployment decision and
still requires authentication and tenant isolation before public exposure.

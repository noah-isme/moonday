# Architecture Decision Records

Architecture Decision Records explain durable constraints: what was decided, why, and what follows from it. They are not implementation tutorials or a task backlog.

## Status vocabulary

- **Proposed:** under discussion and not yet binding.
- **Accepted:** the current architectural rule.
- **Superseded:** replaced by a newer ADR, which must be linked.
- **Deprecated:** still present but scheduled for removal.

## Accepted decisions

| ADR                                                 | Decision                                                          |
| --------------------------------------------------- | ----------------------------------------------------------------- |
| [0001](0001-sveltekit-modular-monolith.md)          | Use a SvelteKit modular monolith for the private MVP              |
| [0002](0002-postgresql-drizzle-pgvector.md)         | Use PostgreSQL, Drizzle, and pgvector for durable state           |
| [0003](0003-ai-provider-abstraction.md)             | Route model calls through a provider abstraction                  |
| [0004](0004-conservative-user-controlled-memory.md) | Make memory conservative, relevant, and user-controlled           |
| [0005](0005-terminal-client-shared-core.md)         | Terminal client of the shared Moonday core                        |
| [0006](0006-terminal-hardening-boundaries.md)       | Explicit config, cancellation, capability, and context boundaries |
| [0007](0007-private-vps-staging.md)                 | Private VPS staging with explicit operational boundaries          |

## Creating an ADR

Copy this shape into the next numbered file:

```md
# NNNN: Short decision title

- Status: Proposed
- Date: YYYY-MM-DD

## Context

## Decision

## Consequences
```

Create an ADR before materially changing service boundaries, durable storage, provider coupling, memory consent, identity/tenancy, or private-data handling.

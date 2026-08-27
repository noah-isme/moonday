# 0001: Use a SvelteKit modular monolith

- **Status:** Accepted
- **Date:** 2026-08-26

## Context

MOONDAY is a private, single-user product whose main loop is a web conversation backed by persistence and model calls. A separate API service would add deployment, authentication, schema-sharing, and operational complexity before the product requires independent scaling.

## Decision

Build the application as a SvelteKit modular monolith. Pages and API handlers live in `src/routes`; reusable server-only domain logic lives in `src/lib/server`; browser state and voice wrappers live in `src/lib` outside the server boundary. Bun is the primary development tool, while code should remain reasonably Node-compatible.

Do not add a separate Elysia, Hono, or other backend until independent deployment or scaling is demonstrated to be necessary.

## Consequences

- One repository, type system, deployment unit, and request lifecycle keep the private MVP simple.
- Route handlers must stay thin enough that domain services remain testable.
- Server-only imports and secrets must never cross into browser bundles.
- A future service split requires a new ADR and explicit ownership of authentication, data, streaming, and error contracts.

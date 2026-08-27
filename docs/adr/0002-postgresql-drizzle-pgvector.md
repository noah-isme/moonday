# 0002: Use PostgreSQL, Drizzle, and pgvector for durable state

- **Status:** Accepted
- **Date:** 2026-08-26

## Context

MOONDAY needs relational ownership and deletion behavior for conversations, messages, moods, memories, reflections, profiles, and provider logs. Relevant-memory retrieval also needs vector similarity without introducing another datastore in the private MVP.

## Decision

Use PostgreSQL as the durable source of truth, Drizzle ORM for schema and ordinary queries, and pgvector for memory embeddings. Keep database access under `src/lib/server/db`. Raw SQL is limited to extension setup or vector operations that Drizzle cannot express cleanly.

The embedding dimension is configured in one schema boundary and must match the active embedding model. Migrations are required for schema changes.

## Consequences

- Relational data, vector search, transactions, and cascade behavior share one operational system.
- Local development requires PostgreSQL with pgvector enabled.
- Changing the embedding model may require re-embedding and a schema migration.
- Migration history must have one clearly documented authoritative location.
- A different database or ORM requires a superseding ADR.

# MOONDAY Work Queue

This is the short executable queue. Product intent belongs in [PRD.md](PRD.md); sequencing belongs in [ROADMAP.md](ROADMAP.md); completed history remains in [docs/product-backlog.md](docs/product-backlog.md).

## Documentation baseline

- [x] Add a canonical product requirements document.
- [x] Add an as-built architecture document.
- [x] Record foundational architecture decisions.
- [x] Add an interface and behavior design contract.
- [x] Add a forward-looking roadmap and operational work queue.
- [ ] Keep these documents updated when their source-of-truth code or decisions change.

## Immediate engineering work

- [ ] Run and record a clean `bun run check`, `bun run lint`, and `bun run test` baseline.
- [ ] Run database-backed tests against a fresh PostgreSQL container and migrations.
- [ ] Run Playwright and visual snapshots at supported desktop and mobile sizes.
- [ ] Choose and document the authoritative migration directory; remove ambiguity between `drizzle/` and `src/lib/server/db/migrations/` in a dedicated change.
- [ ] Audit every API handler for the documented structured-error envelope.
- [ ] Add a privacy-focused integration test proving transient attachments are not persisted or extracted as memories by default.
- [ ] Add an encryption operations note covering key generation, backup, loss, and future rotation.
- [ ] Measure local embedding cold-start latency and document the expected first-query behavior.

## Before any public deployment

- [ ] Add authentication and secure sessions.
- [ ] Enforce per-user authorization on every conversation, message, memory, mood, reflection, and feedback query.
- [ ] Add CSRF, origin, rate-limit, upload, URL-fetch, and security-header review.
- [ ] Configure managed secrets, encrypted backups, restore testing, and log retention.
- [ ] Publish a user-facing privacy explanation and deletion/export workflow.

## Maintenance rule

Each task should link to a test, issue, pull request, or ADR when it becomes active. Remove completed one-off tasks from this file after their outcome is captured in durable documentation or release notes.

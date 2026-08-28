# 0007: Run a private VPS staging environment with explicit operational boundaries

- Status: Accepted
- Date: 2026-08-28

## Context

MOONDAY now has a shared conversation core, explicit cancellation behavior,
deny-by-default capabilities, transient terminal context, and a loopback-only
web process. Those boundaries are useful only if the first remote environment
does not quietly turn the private MVP into a public, single-tenant service.
The project needs a repeatable staging target for real runtime, database, and
provider smoke tests without adding public exposure or weakening the existing
privacy contract.

## Decision

### Private ingress and runtime

The staging target is Ubuntu 24.04 LTS with a dedicated unprivileged
`moonday` service account. The generated SvelteKit server runs under systemd
with the pinned Bun 1.3.5 runtime and binds only to `127.0.0.1:3000`.
Tailscale is the only application ingress: Tailscale Serve exposes the
loopback service privately to the tailnet. Tailscale Funnel, public reverse
proxies, and public application ports are explicitly out of scope.

The liveness endpoint is process-only. The readiness endpoint performs a
bounded PostgreSQL check and returns a generic failure response when the
service is not ready. Neither endpoint calls an AI provider or includes
credentials, connection strings, or raw provider errors.

### Database and secrets

Staging uses a fresh managed PostgreSQL 16 database with pgvector enabled and
TLS verification configured. It must not be populated by cloning personal or
production conversation data. The application runtime and migration process
use separate database credentials. The runtime account is not the schema
migration owner.

Database backups or point-in-time recovery are enabled before the first
deployment. A migration-changing release requires an operator-provided backup
reference and backward-compatible migrations. Schema rollback is a restore or
forward migration decision; the release process never runs down migrations.

Provider keys, database URLs, the 32-byte `ENCRYPTION_KEY`, and TLS material
remain in protected files on the VPS. GitHub Actions receives only the
metadata and short-lived access needed to deliver a selected release through
Tailscale and pinned-host-key SSH.

### Delivery and rollback

Staging deployment is manual and SHA-pinned. The protected GitHub Actions
`staging` environment verifies that the requested full SHA is reachable from
`main`, runs the normal quality gates, packages the generated build and
migration sources without `.env` files or `node_modules`, and transfers the
release over the private network. A root-owned, narrowly permitted deployment
wrapper performs the migration gate, atomically switches the `current`
symlink, restarts systemd, and verifies readiness.

The host retains the current release and the previous three release trees.
If readiness or smoke verification fails, the previous application symlink
can be restored and the service restarted. Rollback does not reverse database
migrations; database recovery follows the managed PostgreSQL backup/restore
procedure.

## Consequences

- Staging exercises the same built server, Bun runtime, database migrations,
  encryption configuration, and provider configuration used by the private
  application without making the app internet-facing.
- Deployment failures are visible at configuration, migration, readiness, and
  smoke-test boundaries instead of being hidden by import-time migration or
  provider fallback behavior.
- A staging operator must maintain Tailscale ACLs, the VPS firewall, managed
  database backups, secret permissions, and the release retention policy.
- The health endpoints are operational signals, not authentication. The
  single-local-user model, loopback assumptions, and lack of tenant isolation
  still make this unsuitable for public production.
- Normal chat remains conversation-only. Shell, arbitrary filesystem access,
  browser automation, device control, tools, autonomous loops, and agent mode
  are not enabled by this deployment decision. Terminal `stdin` and `--file`
  context remain untrusted, transient input, and cancellation still persists
  the user row while discarding partial assistant output.

The operator procedure is documented in
[`docs/deployment/vps-staging.md`](../deployment/vps-staging.md). This ADR
adds an operational deployment boundary; it does not supersede ADR 0001,
0002, 0003, 0004, 0005, or 0006.

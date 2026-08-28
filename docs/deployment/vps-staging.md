# Private VPS staging deployment

This runbook describes the supported remote staging shape for MOONDAY. It is
an operator guide, not a public-production deployment recipe.

The staging environment is deliberately private:

- Ubuntu 24.04 LTS VPS, assumed baseline: 2 vCPU, 4 GB RAM, and 40 GB disk.
- Bun 1.3.5 under systemd, running the app as an unprivileged `moonday` user.
- Tailscale Serve as private ingress to `127.0.0.1:3000`.
- No Tailscale Funnel, public reverse proxy, or public application port.
- A fresh managed PostgreSQL 16 database with pgvector and TLS.
- No production or personal database clone.
- Manual full-SHA GitHub Actions delivery through a protected `staging`
  environment.

The current application has one local user and no authentication or tenant
isolation. Keep staging private to a tightly controlled tailnet. Do not expose
it to the public internet.

## Topology

```text
operator browser / SSH client
            |
            v
       Tailscale tailnet
            |
            v
Tailscale Serve (private HTTPS; no Funnel)
            |
            v
127.0.0.1:3000  -- systemd -->  Bun 1.3.5 / SvelteKit
                                      |
                                      v
                         managed PostgreSQL + pgvector (TLS)
```

The app process must remain loopback-bound. Tailscale provides private
network reachability; it does not turn terminal or web requests into shell,
filesystem, browser, tool, or device-control permissions.

## Prerequisites

Before bootstrapping the host, an operator should have:

1. An Ubuntu 24.04 LTS VPS with a current security update and an out-of-band
   provider console.
2. Tailscale installed and enrolled with a hostname reserved for staging.
3. A Tailscale ACL that permits only the intended operators and deployment
   identity to reach the host. Use Tailscale SSH or a narrowly scoped SSH
   path; do not open SSH to the public internet.
4. A managed PostgreSQL 16 instance with pgvector available, TLS verification,
   network restrictions to the VPS, automated backups/PITR, and a tested
   restore procedure.
5. Two database roles: a runtime role for application queries and a migration
   role for schema changes. Use separate passwords and connection URLs.
6. A fresh staging database. Never restore a production or personal MOONDAY
   database into this environment for convenience.
7. A protected GitHub Actions environment named `staging`, a manual workflow,
   pinned SSH host keys, and a Tailscale workload identity/ephemeral tag.

## Bootstrap the host

The deployment workstream provides the checked-in service and host wrappers:

- [`deploy/moonday-staging.service`](../../deploy/moonday-staging.service)
- [`deploy/moonday-staging-deploy`](../../deploy/moonday-staging-deploy)
- [`deploy/moonday-staging-rollback`](../../deploy/moonday-staging-rollback)
- [`deploy/moonday-staging.sudoers`](../../deploy/moonday-staging.sudoers)
- [`.github/workflows/deploy-staging.yml`](../../.github/workflows/deploy-staging.yml)

Install and verify the pinned runtime before installing the service. Use the
official Bun distribution method, verify its checksum where provided, and
install the binary at the path expected by the unit (normally
`/usr/local/bin/bun`). Do not substitute an unpinned latest runtime:

```sh
/usr/local/bin/bun --version
# Required: 1.3.5
```

Create dedicated accounts and directories. Keep the `current` path available
for the deployment wrapper to create as a symlink; do not make it a writable
directory owned by the service user.

```sh
sudo useradd --system --home /nonexistent --shell /usr/sbin/nologin moonday
# scp needs a remote command subsystem; keep this account unprivileged and
# restrict its SSH key in authorized_keys, while sudoers below limits its only
# privileged action to the reviewed deployment wrapper.
sudo useradd --system --home /nonexistent --shell /bin/bash moonday-deploy

sudo install -d -o root -g root -m 0755 /opt/moonday
sudo install -d -o root -g moonday -m 0750 /opt/moonday/releases
sudo install -d -o root -g root -m 0755 /etc/moonday
sudo install -d -o moonday-deploy -g moonday-deploy -m 0750 /var/lib/moonday-deploy/incoming
sudo install -d -o moonday -g moonday -m 0750 /var/cache/moonday/transformers
```

Install the unit, wrapper, and restricted sudo policy from the checked-out
release or an operator-reviewed copy. Inspect each file before installing it.

```sh
sudo install -o root -g root -m 0644 deploy/moonday-staging.service \
  /etc/systemd/system/moonday-staging.service
sudo install -o root -g root -m 0750 deploy/moonday-staging-deploy \
  /usr/local/sbin/moonday-staging-deploy
sudo install -o root -g root -m 0750 deploy/moonday-staging-rollback \
  /usr/local/sbin/moonday-staging-rollback
sudo install -o root -g root -m 0440 deploy/moonday-staging.sudoers \
  /etc/sudoers.d/moonday-staging
sudo visudo -cf /etc/sudoers.d/moonday-staging
sudo systemctl daemon-reload
sudo systemd-analyze verify /etc/systemd/system/moonday-staging.service
```

The service should have `NoNewPrivileges`, a read-only view of the release
tree, an explicit writable Transformers cache, restart limits, and a graceful
stop timeout. The deploy identity may invoke only the reviewed root wrapper;
it must not receive general root or unrestricted `systemctl` access.

## Network and Tailscale setup

Bind the app to loopback only. Configure the host firewall and cloud firewall
to deny public inbound traffic. Permit only the Tailscale interface and the
minimal administrative path required for bootstrap. Apply the narrower
Tailscale ACL as the primary access control; do not rely on an application
route being secret.

After the service is healthy, configure Tailscale Serve from the host so the
tailnet hostname forwards to `http://127.0.0.1:3000`. Confirm that the URL is
reachable from an authorized tailnet client and not from an unrelated public
network. Do not use Funnel.

The app's `ORIGIN` must be the HTTPS Tailscale URL, for example
`https://moonday-staging.<tailnet>.ts.net`. Do not set it to a public alias.

## Managed PostgreSQL

Provision a new staging database and enable the `vector` extension using the
managed provider's supported procedure. Require TLS certificate and hostname
verification in both connection URLs. Restrict the database network policy to
the staging VPS (and the provider's administrative path), not the public
internet.

Use separate roles:

- The runtime role is stored in `DATABASE_URL` and is read by the app service.
- The migration role is stored in `MIGRATION_DATABASE_URL` and is read only by
  the explicit deployment migration step.

Apply migrations before the new release becomes current. Migrations must be
backward-compatible with the currently running release so a failed application
restart can roll back the code without reversing the schema.

Enable automated backups or point-in-time recovery before the first deployment.
For every release that changes `src/lib/server/db/migrations/`, create or
identify a backup and record its reference in the workflow input. A backup
reference is an operator assertion that the backup exists; it is not a
substitute for periodically testing a restore.

## Secret and configuration handling

Copy only safe names and placeholders from [`.env.example`](../../.env.example).
The example file is not a staging secret file. Put the runtime environment in
`/etc/moonday/staging.env` and keep it readable only by root and the service
account's group. Put the migration URL in a separate root-readable file used
by the deployment wrapper.

Recommended ownership and modes are:

```sh
sudo chown root:moonday /etc/moonday/staging.env
sudo chmod 0640 /etc/moonday/staging.env
sudo chown root:root /etc/moonday/migration.env
sudo chmod 0600 /etc/moonday/migration.env
```

The deploy account writes only the incoming archive and its adjacent SHA-256
file. The root wrapper verifies that checksum before extracting an archive and
removes both files after a successful deployment.

The staging environment must set these values:

| Variable                     | Staging rule                                                             |
| ---------------------------- | ------------------------------------------------------------------------ |
| `APP_ENV`                    | `staging`                                                                |
| `NODE_ENV`                   | `production`                                                             |
| `HOST`                       | `127.0.0.1`                                                              |
| `PORT`                       | Exactly `3000` for the checked-in unit and readiness probe               |
| `ORIGIN`                     | HTTPS Tailscale Serve URL                                                |
| `DATABASE_URL`               | Managed PostgreSQL runtime URL with `sslmode=require` or verification    |
| `MIGRATION_DATABASE_URL`     | Managed PostgreSQL migration URL with TLS; deploy step only              |
| `DEFAULT_AI_PROVIDER`        | Explicit provider selected by the operator, normally `groq`              |
| `DEFAULT_AI_MODEL`           | A valid model for that provider, currently `openai/gpt-oss-20b` for Groq |
| provider API key             | Present only for the selected provider and kept on the VPS               |
| `ENCRYPTION_KEY`             | Exactly 32 bytes; preserve it across releases                            |
| `MOONDAY_RELEASE_SHA`        | Full deployed commit SHA, set by the release process                     |
| `MOONDAY_TRANSFORMERS_CACHE` | Writable cache path, normally `/var/cache/moonday/transformers`          |

Generate an encryption key in a mode-600 temporary file; do not print or
commit it. The command below produces 32 printable bytes from 24 random bytes
of entropy and verifies its length without echoing the value:

```sh
umask 077
key_file="$(mktemp /tmp/moonday-encryption-key.XXXXXX)"
openssl rand -base64 24 | tr -d '\n' > "$key_file"
test "$(wc -c < "$key_file")" -eq 32
printf 'Copy the value from %s into /etc/moonday/staging.env with sudoedit.\n' "$key_file"
rm -- "$key_file"
# Required: 32
```

Paste the value into the protected VPS environment through the provider's
secret mechanism or a root-only editor. Do not put it in GitHub Actions,
issues, logs, shell history, screenshots, or the repository. Losing it makes
encrypted message and memory content unrecoverable even if the database is
restored.

The GitHub environment may contain only deployment metadata and access
material: the Tailscale workload identity, deploy SSH private key, pinned
`known_hosts`, staging tailnet hostname, and deploy username. It must not
contain `DATABASE_URL`, `MIGRATION_DATABASE_URL`, provider API keys,
`ENCRYPTION_KEY`, cookies, or bearer tokens. The workflow must never print
environment files, command environments, SSH private keys, or raw provider
errors.

## First start and readiness

Create the first reviewed release with the deployment workflow or an
operator-controlled bootstrap transfer. Do not start the service until the
release contains `build/`, `server.mjs`, `package.json`, the lockfile, and the
authoritative migration files. Production dependencies are installed on the
host with the pinned lockfile; `.env` files and `node_modules` are never
packaged from a developer workstation.

Enable the service after its environment file and `current` symlink exist:

```sh
sudo systemctl enable moonday-staging
sudo systemctl restart moonday-staging
sudo systemctl status --no-pager moonday-staging
```

Check liveness and readiness locally on the host:

```sh
curl --fail --silent http://127.0.0.1:3000/api/health/live
curl --fail --silent http://127.0.0.1:3000/api/health/ready
```

Expected liveness is `200` with `{"status":"ok"}`. Expected readiness is
`200` with `{"status":"ready"}` and release metadata. A readiness `503` is
generic by design; inspect `journalctl` and the protected configuration rather
than exposing provider or database details to callers.

Useful non-secret diagnostics:

```sh
sudo journalctl -u moonday-staging -n 100 --no-pager
sudo systemctl show moonday-staging -p ActiveState -p SubState -p ExecMainStatus
```

## Manual SHA deployment

Use `.github/workflows/deploy-staging.yml` through GitHub's **Run workflow**
control. The workflow must:

1. Accept a full commit SHA and verify that it is reachable from `main`.
2. Run `bun run check`, `bun run lint`, `bun run test`, `bun run build`, and
   the available end-to-end checks before packaging.
3. Require a non-empty backup reference when the selected commit changes the
   migration directory.
4. Package only the selected release, build output, runtime dependencies, and
   migration sources. Never include `.env`, credentials, or a developer's
   `node_modules`.
5. Join the tailnet using the configured short-lived workload identity and
   connect over SSH with a pinned host key.
6. Let the root-owned host wrapper install dependencies, run the explicit
   runtime migration command with the migration role, atomically switch
   `/opt/moonday/current`, restart systemd, and wait for readiness.
7. Verify the returned release SHA and both health endpoints. A real provider
   generation is a staging smoke test, not a CI unit test, and must be run only
   after the operator has confirmed provider billing and privacy expectations.

The protected environment should serialize deployments, and the host wrappers
also take `/run/lock/moonday-staging.lock` so a deployment and rollback cannot
run concurrently. Do not manually change `current` while a workflow is active.
If a workflow fails before the symlink switch, the previous release remains in
place. If it fails after the switch, use the rollback procedure below.

## Post-deploy smoke tests

Run the following from an authorized tailnet client or through the host's
loopback. Avoid putting secret values in commands or output:

```sh
curl --fail --silent https://moonday-staging.<tailnet>.ts.net/api/health/live
curl --fail --silent https://moonday-staging.<tailnet>.ts.net/api/health/ready

# Run the catalog-only provider probe as the service user, with its protected
# environment loaded by the shell; do not print that file.
sudo -u moonday -- bash -lc \
  'set -a; . /etc/moonday/staging.env; set +a; cd /opt/moonday/current && bun run moonday doctor'
```

Then verify one intentionally small, non-sensitive real conversation through
the web or CLI. Confirm the response uses the configured provider/model and
that the conversation is visible from both interfaces. Do not make paid API
calls part of the automated test suite.

For the terminal path, also verify:

- a normal prompt works with no shell/filesystem/browser/tool/device-control
  capability;
- piped text and `--file` are treated as untrusted transient context;
- a missing file, oversized input, invalid provider, and invalid model produce
  concise errors without secrets;
- history and continuation resolve the same database rows as the web app; and
- an ambiguous conversation ID prefix is rejected rather than guessed.

## Cancellation and database verification

The shared turn invariant is:

1. Once accepted, the user message remains persisted.
2. Ctrl+C or an aborted request propagates to the provider.
3. Partial assistant text is never persisted.
4. The assistant row and provider log are committed together only after a
   successful provider completion.
5. A cancellation race after that transaction may leave a complete assistant
   response, but never a partial response.

Exercise these cases against staging with a disposable test conversation:

- cancel before the first token;
- cancel after one or more tokens;
- cancel near completion;
- allow a provider failure after tokens; and
- send a normal completion.

Inspect only metadata/counts or the specific disposable conversation. Confirm
that the user row exists for accepted turns, no partial assistant row or
provider log exists for interrupted/failed turns, and exactly one complete
assistant row exists for normal completion. Do not paste private message
content into tickets or deployment logs.

## Rollback and retention

Application rollback is a symlink and process operation, not a database
rollback. Use the reviewed host rollback wrapper:

```sh
sudo /usr/local/sbin/moonday-staging-rollback
curl --fail --silent http://127.0.0.1:3000/api/health/ready
```

The wrapper should select the previous known-good release, restart the service,
wait for readiness, and report the resulting SHA. If the release included a
schema change, keep the code rollback only when the migration is backward
compatible. Otherwise stop and use the managed PostgreSQL restore/forward-fix
procedure with an operator-approved backup reference.

Retain the current release plus the previous three release trees. Remove
older artifacts only after confirming the active symlink and the retained
release list; never delete the active release or the shared Transformers
cache. Keep database backups according to the managed provider policy even
after old application releases are removed.

## Operations and exit criteria

Before calling staging usable, record:

- the VPS image, Bun version, systemd unit checksum, and deployed SHA;
- a clean `bun audit --production` result; the current full development audit
  still reports one moderate Drizzle Kit config-loader `esbuild` advisory that
  is not present in the production dependency graph and must be resolved before
  public production;
- Tailscale ACL and Serve configuration, with no Funnel/public port;
- database provider, pgvector availability, TLS verification, role separation,
  backup/PITR status, and a restore-test reference;
- protected environment file ownership/modes and a secret-rotation owner;
- successful liveness/readiness, provider doctor, one real generation, and the
  cancellation/transient-context checks; and
- the rollback SHA and the retained release list.

This runbook does not authorize or implement agent mode, shell execution,
repository scanning, arbitrary filesystem exploration, browser control, device
control, autonomous loops, automatic tool execution, public authentication,
multi-user tenancy, or production exposure. Those require separate product,
security, and architecture decisions.

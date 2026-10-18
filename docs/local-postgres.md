# Local database

MOONDAY stores its data in PostgreSQL with the pgvector extension. For local development there are two options: the embedded PGlite database (default, no Docker) and PostgreSQL in Docker. This document is for local development only. Private VPS staging uses a fresh managed PostgreSQL database, TLS, separate runtime/migration credentials, and operator-managed backups; see the [VPS staging deployment runbook](deployment/vps-staging.md).

## Default: embedded PGlite

PGlite is PostgreSQL compiled to WebAssembly and run inside the app process, with pgvector included. `bun run dev` needs no Docker and no running database server. It is selected purely by the `DATABASE_URL` scheme, which `.env.example` sets by default:

```env
DATABASE_URL="pglite:./.pglite/dev"
```

URL forms:

- `pglite:./.pglite/dev` stores data in that directory, relative to where you run the command. An absolute path (`pglite:/abs/dir`) also works.
- `pglite:memory` is a throwaway in-memory database, handy for one-off runs such as `DATABASE_URL=pglite:memory bun run test`.
- The path must name a dedicated subdirectory. An empty path (`pglite:`), `.`, the working directory, one of its parent directories, or `/` is refused before anything is written.

Data lives in `.pglite/` (git-ignored). PGlite applies pending migrations automatically when it opens, so a fresh clone needs only `bun install` and `bun run dev`. Set `MOONDAY_PGLITE_AUTO_MIGRATE=0` to opt out and run `bun run db:migrate` yourself; the opt-out applies to the app runtime (`bun run dev`, the terminal client) and to the `db:seed`, `db:reset` and `db:report` scripts. `bun run db:seed` is optional and creates the initial character profiles.

To wipe the local database, stop anything using it and delete the data directory and its lock file:

```sh
rm -rf .pglite/dev .pglite/dev.lock
```

The Playwright end-to-end tests use `.pglite/e2e` unless `DATABASE_URL` is set. Playwright reuses a dev server that is already running on the same port, and that server keeps whatever database it opened.

### One process per data directory

A PGlite directory can be open in only one process at a time; a second process would silently lose its writes. MOONDAY enforces this with a sibling lock file (`.pglite/dev.lock` for `.pglite/dev`). Stop `bun run dev` before running `db:seed`, `db:reset`, `db:report`, `db:backfill-embeddings`, or `bun run moonday`, or point the script at another directory. If the directory is busy you will see:

```text
PGlite data directory dev is already open by process <pid> (for example `bun run dev`). Stop it first, or point DATABASE_URL at another directory.
```

Stop that process and retry. A lock left behind by a crashed process is detected and taken over automatically; the takeover itself is serialised through a second file, `.pglite/dev.lock.takeover`, so two processes cannot both claim the same stale lock. If a process was killed in the middle of a takeover, the error tells you to delete that `.lock.takeover` file. If a recycled process id makes a stale lock look live, delete the `.lock` file by hand.

### Limits and caveats

- `db:push` and `db:studio` work on PostgreSQL only. `db:generate` needs no database. A future option for Studio or `psql` against PGlite is the separate `@electric-sql/pglite-socket` daemon; it is not set up here.
- PGlite has been verified on Bun 1.4.2 and Node 24. Under Bun 1.3.5 it crashed intermittently in tests, so use the local Bun (1.4.2 or newer) for PGlite scripts.
- With `NODE_ENV=production` or `APP_ENV=staging`, `db:seed`, `db:reset` and the test suite refuse PGlite URLs. Staging and production installs (`bun install --production`) do not include `@electric-sql/pglite-pgvector`, so PGlite cannot run there.
- `db:migrate` runs `src/lib/server/db/migrate.ts` for both drivers. For PGlite it uses the factory's own migration runner. It checks `MIGRATION_DATABASE_URL` before `DATABASE_URL`, so pass `MIGRATION_DATABASE_URL=` explicitly when you switch databases on the command line.

## Alternative: PostgreSQL with Docker

The Docker setup runs PostgreSQL with pgvector at `localhost:5433`, so it does not conflict with a PostgreSQL instance that may already use port `5432`. Use it for CI parity or when you want `psql`, `db:push`, or `db:studio`.

### Start the database

```sh
docker compose -f docker-compose.postgres.yml up -d
```

Or use the project shortcut:

```sh
bun run db:up
```

If a prior local MOONDAY container named `moonday-postgres` already exists, `db:up` starts and reuses it instead of replacing it. This preserves its local database data.

Check that it is ready:

```sh
docker compose -f docker-compose.postgres.yml ps
```

The `postgres` service should report `healthy`.

### Configure MOONDAY

Copy the environment template if needed, then use this local connection string:

```env
DATABASE_URL="postgres://moonday:moonday@localhost:5433/moonday"
```

The Compose credentials are intentionally development-only. Change them before exposing the database outside your local machine.

### Apply the schema and run the app

```sh
MIGRATION_DATABASE_URL= bun run db:migrate
bun run db:seed
bun run dev
```

`db:seed` is optional but creates the initial character profiles.

### Stop or inspect the database

```sh
# Stop while keeping local data
bun run db:down

# Follow database logs
docker compose -f docker-compose.postgres.yml logs -f postgres
```

### Reset local database data

This deletes the Docker volume and all local MOONDAY conversations, memories, and mood data. It cannot be undone.

```sh
docker compose -f docker-compose.postgres.yml down -v
docker compose -f docker-compose.postgres.yml up -d
MIGRATION_DATABASE_URL= bun run db:migrate
bun run db:seed
```

### Connect with psql

```sh
psql "postgres://moonday:moonday@localhost:5433/moonday"
```

### Separate databases

Keep tests and manual experiments out of the database `.env` points at. Create extra databases in the same container:

```sh
docker exec moonday-postgres psql -U moonday -d postgres -c 'CREATE DATABASE moonday_dev'
DATABASE_URL="postgres://moonday:moonday@localhost:5433/moonday_dev" MIGRATION_DATABASE_URL= bun run db:migrate
DATABASE_URL="postgres://moonday:moonday@localhost:5433/moonday_dev" bun run db:seed
```

An explicit `DATABASE_URL` in the command wins over `.env`, so `.env` never has to change. To make the dev database your default, change one line in `.env`:

```sh
DATABASE_URL=postgres://moonday:moonday@localhost:5433/moonday_dev
```

`db:migrate` runs drizzle-orm's migrator and reads `MIGRATION_DATABASE_URL` before `DATABASE_URL`, so keep it empty (as above) unless you mean to migrate that database. Re-run `db:migrate` against each database after pulling new migrations.

Safety rails:

- Unit tests read `DATABASE_URL` from `.env.test.local` (gitignored) and abort before connecting when the database name does not match `(^|_)test($|_)`. The check is skipped when `CI` is set, because CI runs against a fresh database named `moonday`.
- `db:seed` and `db:reset` refuse database names that do not match `(^|_)(test|dev)($|_)`, in CI as well.
- Set `MOONDAY_ALLOW_NON_TEST_DB=1` to override either check deliberately.
- The three formerly `.env`-bound suites (`chat.turn`, `cli.session`, `streaming`) now follow the same rule, so `.plans/emotional-moon/run-envbound.sh` is no longer needed.

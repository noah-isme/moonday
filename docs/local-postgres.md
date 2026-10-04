# Local PostgreSQL with Docker

MOONDAY uses PostgreSQL with the pgvector extension for its memory schema. The local Docker setup runs it at `localhost:5433`, so it does not conflict with a PostgreSQL instance that may already use port `5432`.

This document is for local development only. Private VPS staging uses a fresh
managed PostgreSQL database, TLS, separate runtime/migration credentials, and
operator-managed backups; see the [VPS staging deployment runbook](deployment/vps-staging.md).

## Start the database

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

## Configure MOONDAY

Copy the environment template if needed, then use this local connection string:

```env
DATABASE_URL="postgres://moonday:moonday@localhost:5433/moonday"
```

The Compose credentials are intentionally development-only. Change them before exposing the database outside your local machine.

## Apply the schema and run the app

```sh
bun run db:migrate
bun run db:seed
bun run dev
```

`db:seed` is optional but creates the initial character profiles.

## Stop or inspect the database

```sh
# Stop while keeping local data
bun run db:down

# Follow database logs
docker compose -f docker-compose.postgres.yml logs -f postgres
```

## Reset local database data

This deletes the Docker volume and all local MOONDAY conversations, memories, and mood data. It cannot be undone.

```sh
docker compose -f docker-compose.postgres.yml down -v
docker compose -f docker-compose.postgres.yml up -d
bun run db:migrate
bun run db:seed
```

## Connect with psql

```sh
psql "postgres://moonday:moonday@localhost:5433/moonday"
```

## Separate databases

Keep tests and manual experiments out of the database `.env` points at. Create extra databases in the same container:

```sh
docker exec moonday-postgres psql -U moonday -d postgres -c 'CREATE DATABASE moonday_dev'
DATABASE_URL="postgres://moonday:moonday@localhost:5433/moonday_dev" bun run db:migrate
DATABASE_URL="postgres://moonday:moonday@localhost:5433/moonday_dev" bun run db:seed
```

An explicit `DATABASE_URL` in the command wins over `.env`, so `.env` never has to change. To make the dev database your default, change one line in `.env`:

```sh
DATABASE_URL=postgres://moonday:moonday@localhost:5433/moonday_dev
```

Re-run `db:migrate` against each database after pulling new migrations.

Safety rails:

- Unit tests read `DATABASE_URL` from `.env.test.local` (gitignored) and abort before connecting when the database name does not match `(^|_)test($|_)`. The check is skipped when `CI` is set, because CI runs against a fresh database named `moonday`.
- `db:seed` and `db:reset` refuse database names that do not match `(^|_)(test|dev)($|_)`, in CI as well.
- Set `MOONDAY_ALLOW_NON_TEST_DB=1` to override either check deliberately.
- The three formerly `.env`-bound suites (`chat.turn`, `cli.session`, `streaming`) now follow the same rule, so `.plans/emotional-moon/run-envbound.sh` is no longer needed.

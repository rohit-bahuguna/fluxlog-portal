# monitoring-portal-portal

Observability & diagnostics portal for web clients. Collects Angular
telemetry (crashes, UI freezes, memory leaks, network failures), business
action logs, and drives an automated issue-ticket workflow.

- **API:** Bun + [Elysia](https://elysiajs.com) (`server/`)
- **UI:** Preact + Vite SPA (`ui/`)
- **Storage:** MySQL (users, clients, tickets) + ClickHouse (event analytics)

## Run locally (development)

Requires local MySQL on `localhost:3306` and ClickHouse on `localhost:8123`
(see `.env.example` → copy to `.env`).

```bash
bun install
bun run dev            # API on http://localhost:4000 (auto-runs DB migrations)
bun run ui:dev         # Vite dev server for the SPA
```

The seeded admin account (`admin@rohit.com`) is created by the database
migrations with a non-documented credential and is **forced to change its
password on first login**. No default password is published in this repository;
after the first login, sign in with the new password you set.

## Run with Docker — one-command setup (`scripts/start.sh`)

`start.sh` runs on the **host** (Windows **or** Linux/Ubuntu) and does
everything:

1. Detects the OS (Windows / Linux)
2. Checks MySQL & ClickHouse — installs them if missing:
   - **MySQL:** `apt` on Linux; winget/Chocolatey on Windows
   - **ClickHouse:** native `apt` install on **Linux only**; on Windows it runs
     as the official `clickhouse/clickhouse-server` Docker container (no
     native Windows build exists)
     Existing installs are never touched.
3. Creates the database + user + password from `.env` (idempotent)
4. Builds & starts the Docker stack — the container connects to those
   databases with the same `.env` credentials (`host.docker.internal`)

```bash
cp .env.example .env            # fill in JWT_SECRET + MYSQL/CLICKHOUSE passwords
bash scripts/start.sh           # Linux: bash; Windows: Git Bash or WSL
bash scripts/start.sh stop      # stop the Docker stack (docker compose down)
curl http://localhost:4000/health
```

**Windows note:** run `start.sh` from **Git Bash** or **WSL** (comes with
Docker Desktop). If winget/Chocolatey are missing, install MySQL Server
manually and rerun. On Linux, ClickHouse is always installed natively via
apt — never as a Docker container.

- The databases are created by `start.sh`; schemas/migrations are applied
  idempotently by the server at startup (`server/db/init.ts`). Existing
  MySQL/ClickHouse instances are never modified.
- `MYSQL_HOST`/`CLICKHOUSE_HOST` in `.env` (`localhost`) are for local
  development; `docker-compose.yml` overrides them to `host.docker.internal`
  for the container.
- `docker compose down` stops the container only — databases on your machine
  keep running.

## Ingest payloads

ERP clients post to `POST /api/v1/monitoring/sync` (see `server/modules/ingest`).

## Project layout

```
server/db         MySQL + ClickHouse clients and migrations runner
server/modules    ingest · auth · users · clients · reports · issues
server/middleware JWT auth + RBAC helpers
ui/src            Preact SPA (pages, components, hooks, api client)
migrations        SQL schemas (MySQL) & DDL (ClickHouse)
scripts           entrypoint.sh (container bootstrap) · start.sh (host setup)
```

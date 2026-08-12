# FluxLog Portal — Tech Lead Code Review (2026-08-12)

**Reviewed scope:** `fluxlog-portal` (Bun + Elysia API in `server/`, Preact + Vite UI in `ui/`, MySQL + ClickHouse, Docker). ~60 files, no tests, 4 commits. Cross-referenced with `fluxlog-sdk` / `fluxlog-portalin` where they interact.

---

## 1. What's actually good

- **Clean modular structure** — `server/modules/*` split by domain (auth/users/clients/ingest/reports/issues), middleware separated.
- **Telemetry auth is a real security control** — API-key + project-id + origin whitelist with a 5-min cache.
- **ClickHouse usage is genuinely idiomatic** — `LowCardinality`, `DateTime64(3)` + `DoubleDelta` codec, monthly partitioning, `ORDER BY (tenant_id, timestamp, event_type)` matches the real query patterns.
- **RBAC is thoughtfully layered** — page + action level permissions, key redaction, assignee-only ticket mutation rules.
- **Ingest endpoint is forgiving by design** — snake_case/camelCase aliases, tolerant timestamps, per-event error reclassification.
- **Idempotent "never touch existing DBs" setup story** (`start.sh`, entrypoint TCP-waits, retry logic).
- **Good docs discipline** — README, `ui_architecture.md`, decision records under `docs/`.

---

## 2. Critical security issues

### CRITICAL-1: Hardcoded credential backdoor in login
`server/modules/auth/auth.service.ts:25-31` — plaintext `admin@rohit.com` / `admin123` fallback in production code. Exists only because the seed hash in `migrations/mysql/001_init.sql:34-45` is a fake placeholder (not a valid bcrypt of `admin123`).

**Fix:** real bcrypt seed hash + remove fallback. Dev backdoors, if ever needed, must be gated by `NODE_ENV !== 'production'` and a separate env var.

### CRITICAL-2: Local file disclosure via SPA catch-all
`server/index.ts:56-73` — `path.join(uiDist, targetPath)` with a URL-decoded path param. `GET /..%2F..%2F..%2F.env` serves the repo root's `.env` (JWT secret, DB passwords). Works in Docker too (`/app/*`).

**Fix:** resolve + verify the file stays under `ui/dist`; `@elysiajs/static` is installed but never used.

### CRITICAL-3: Subdomain wildcard bypass in origin whitelist
`server/middleware/telemetry-security.ts:74-81` — `formattedOrigin.endsWith(domain)` means `*.example.com` also matches `https://badexample.com`. Parse the origin with `new URL()` and compare `hostname.endsWith('.' + domain)`.

### HIGH-1: CORS wide open + cookie auth
`server/index.ts:21` — `.use(cors())` reflects any origin with credentials. SameSite=Lax limits the blast radius, but login CSRF remains possible (no content-type check).

**Fix:** explicit origin whitelist via env; validate `Content-Type` on login.

### HIGH-2: Privilege data exposed + escalation paths
- `users.routes.ts:8-25` — full permission lists returned to any authenticated user.
- `users.routes.ts:66-75` — a DEVELOPER with `manage_users` can delete any ADMIN (only self-deletion is blocked). Deleting/promoting admins must require `role === 'ADMIN'`.
- `UserManagement` mirrors this in the UI.

### HIGH-3: Unbounded ingest
- No body-size limit on `/monitoring/sync`.
- `t.Any()` for `activeComponents*` bypasses validation.

### MED: Misc hardening
- JWT fallback secret (`auth.middleware.ts:3`) — tokens forgeable when `.env` is missing. Fail fast in production.
- `err.message` returned verbatim in many route catches (users/issues/ingest) — internal DB errors leak.
- No rate limiting on `/login` or ingest.
- No security headers on SPA responses.
- JWT: 24h expiry, no revocation on logout/password change/role change; permissions in the token go stale.

---

## 3. Backend correctness & robustness

### HIGH: `syncHistoricalIssues()` runs on *every* `GET /issues`
`issues.service.ts:34-37` — every list fetch triggers full-table ClickHouse scans (3 aggregate queries) plus MySQL write round-trips per group. Fire-and-forget, so concurrent loads overlap. Also re-increments `occurrence_count` on every scan (count inflation).

**Fix:** scheduled job with a DB-backed watermark; incremental scans only.

### HIGH: N+1 ClickHouse queries during ingest
`ingest.service.ts:121-125` → `evaluateAutoIssue` fires one ClickHouse COUNT per error event. A 2100-event storm = 2100 serial queries.

**Fix:** batch — one grouped query per ingest window.

### HIGH: `generateTicketKey` race
`issues.service.ts:23-27` — `MAX(id) + 101` outside a transaction; collides under concurrency and mis-numbers after deletes.

**Fix:** derive `ISSUE-<insertId+100>` after insert with a temporary unique key.

### HIGH: `createOrIncrementIssue` check-then-insert race
`issues.service.ts:152-169` — SELECT-then-INSERT/UPDATE is not atomic; duplicate tickets under concurrency.

**Fix:** MySQL `GET_LOCK` around the critical section.

### MED: Error/issue pipeline duplicated three ways
Rules live in `evaluateAutoIssue`, `syncHistoricalIssues`, and `createOrIncrementIssue` and disagree on thresholds. Centralize the rule engine.

### MED: `ingestDiagnostics` builds rows outside try/catch
`ingest.service.ts:73-111` — one malformed timestamp throws `RangeError` and 500s the whole sync.

### MED: `raw_payload` doubles storage with no TTL
Add a ClickHouse TTL (e.g. `timestamp + INTERVAL 90 DAY`).

### LOW/MED: Misc
- `reports.service.ts` swallows errors into `return []` without logging — empty dashboards look like "no errors".
- `getErrorOccurrences` reports `totalCount = occurrences.length` but `LIMIT 200`.
- `getGlobalOccurrenceMap` — full unpartitioned scan per request; add a time bound.
- `getOverview` hardcodes 24h while the UI offers a time-range selector (decoration only).
- Global error sanitizer maps `NOT_FOUND` to 500.
- Inconsistent 401 vs 403 across routes; `clients` uses 401 for authenticated-but-forbidden.
- Session IDs `tenantId_startTime` can collide.

---

## 4. Data model & migration drift

### HIGH: Drizzle schema stale — raw-SQL workaround
- `portal_users.permissions` exists in migration 003 but **not** in `server/db/schema.ts`; auth/users services bypass Drizzle with hand-written SQL.
- camelCase vs snake_case inconsistency between Drizzle and raw SQL.

### MED: Homegrown migration runner
`init.ts:36-56` runs every `.sql` on every boot, splits on `;`, swallows errors, no version history. Adopt versioned migrations (`drizzle-kit` is installed but unused).

### LOW: No FK between `issue_tickets.tenant_id` and `portal_clients` (documented as intentional denormalization — make it explicit).

---

## 5. Performance & API design

- Every page fires the same `/clients` request (AppShell + each page) — no cache.
- No pagination on issues; no debounce on search inputs (API call per keystroke).
- DiagnosticLogs "search" is client-side over the current page only; occurrence counts computed per page — wrong numbers.
- Server is ~99% `any`; Elysia schema validation/TS inference unused; `strict: true` effectively defeated.
- Inconsistent response envelope; `/api/*` 404s return SPA index.html with HTTP 200.

---

## 6. UI review

### The dashboard is partly fake
`Overview.tsx:51-67` — trend charts are synthesized from totals ("Simulated telemetry chart datasets"). `Overview.tsx:79-84` hardcodes `env: 'production'`, `version: 'v1.0.0'`, `latency: 'Active'`. Status derived from arbitrary error thresholds (`>30` = "offline" — should use `last_seen`). TimeRangeSelector changes chart labels but not data.

### Real bugs
- **ActionLogs contract mismatch** — API has no `id`/`record`/`client`/`user`/`result` columns but the UI uses them all; `log.id` is undefined → Inspect toggles all rows; Result filter never matches.
- **ClientManagement copies masked keys** — `getDsn` uses masked `apiKey` for users without `view_passwords`.
- **useAuth trusts localStorage** for role/permissions before `/me` resolves.
- **Login reveals admin email** in the placeholder.
- **No error boundary / no toasts on load failures**.
- **SessionReplay hardcoded `CRASH_TERMINATED` badge**.

### Maintainability
- Table + drawer + modal pattern copy-pasted 6 times → extract shared components.
- 20+ repeated hex color literals → Tailwind theme tokens.
- 300-650-line files, ~80-line nested-ternary row cells.

---

## 7. Testing, tooling, infrastructure

- **Zero tests** (no `*.test.*` files).
- **No CI.**
- **Lint not wired** — `eslint.config.js` exists, no `lint` script.
- **Docker hygiene** — `oven/bun:latest` (unpinned), runs as root, `bun install` without `--frozen-lockfile`.
- **`postinstall` runs `install-all.js`** — re-runs package managers in subdirs; fragile/non-hermetic.
- **Identity mismatch across docs** — README `[EMAIL_ADDRESS]/admin123`, code seeds `admin@rohit.com`, portalin README says `admin@qbhsoft.com`.

---

## 8. Priority plan

| Priority | Action |
|---|---|
| P0 | Remove credential backdoor + real seed hash |
| P0 | Fix LFI in SPA catch-all |
| P0 | Fix `*.` origin bypass + validate origins at registration |
| P0 | CORS origin whitelist |
| P1 | Move `syncHistoricalIssues` off `GET /issues` → scheduled job + watermark |
| P1 | Batch `evaluateAutoIssue` |
| P1 | Fix `generateTicketKey` + dedup race (lock + upsert) |
| P1 | Align Drizzle schema with DB (`permissions`), kill raw-SQL duplication |
| P1 | Replace simulated overview charts with real ClickHouse time-series queries |
| P1 | Fix ActionLogs contract, masked-DSN copy bug |
| P2 | Versioned migrations, ClickHouse TTL, request-size caps, rate limiting |
| P2 | Server-side pagination + search on diagnostics/issues; stop per-page `/clients` refetch |
| P2 | Tests: rules engine, ingest mapping, telemetry auth |
| P2 | Extract shared table/drawer components, Tailwind tokens, wire lint + CI |
| P3 | Non-root container, pin bun image, frozen lockfile, drop postinstall hack |

---

## 9. Changes implemented (this session)

_TBD — filled in as fixes land._

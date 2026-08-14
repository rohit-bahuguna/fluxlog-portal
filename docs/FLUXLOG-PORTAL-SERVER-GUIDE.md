# FluxLog Portal — Server Guide

This is the reference guide for the **FluxLog Portal server** (`fluxlog-portal/server`).
It documents the full architecture: the Elysia request lifecycle, middleware
(auth, RBAC, rate limiting, telemetry security), every module and endpoint, the
diagnostics ingest pipeline into ClickHouse, the automated issue detector, the
database/startup layer, and — in a dedicated chapter — how the server and the UI
interact over the `/api/v1` contract.

Companion documents: `docs/FLUXLOG-PORTAL-UI-GUIDE.md` (the UI side) and
`docs/FLUXLOG-PORTAL-CODE-REVIEW.md` (findings + required tests).

> **Recent changes (2026-08-12):** this guide reflects the fixes implemented per
> `docs/FLUXLOG-PORTAL-FIX-PLAN.md` — JWT `ver`-claim invalidation, per-user tenant
> scoping, `PATCH /clients/:id`, three new report endpoints (`/trends`,
> `/client-card`, `/actions-snapshot`), a hardened issue detector, and new
> migrations `005`–`007`. Sections affected are §4 (auth/rate-limit), §5.2–§5.6
> (users/clients/issues/reports), §7 (detector), and §8.3 (UI surface).

---

## 1. Overview & tech stack

The portal is a Bun runtime application built with **Elysia**. It provides:

- **Authenticated dashboard APIs** (auth, users, clients, issues, reports) over
  `/api/v1`, secured with JWT (HttpOnly cookie or Bearer), RBAC roles and
  granular permissions.
- **Public telemetry ingest** over `/api/v1/monitoring/sync` (and legacy
  aliases), authenticated by `x-api-key` + `x-project-id` + browser-origin
  allowlist — this is what the FluxLog SDK POSTs to.
- **Serving the built UI** (`ui/dist`) with SPA fallback and a path-traversal guard.
- **A scheduled issue detector** that turns diagnostic events into issue tickets.

| Area | Technology |
|---|---|
| Runtime | Bun (server runs `server/index.ts`) |
| Web framework | Elysia (`elysia`, `@elysiajs/cors`) |
| Users/clients/tickets DB | MySQL via `mysql2` + Drizzle ORM |
| Event analytics DB | ClickHouse (`@clickhouse/client`) |
| Auth | `jsonwebtoken` (JWT HS256), `bcryptjs` (password hashing) |
| UI (served) | Preact SPA in `ui/` (see the UI guide) |

Entry point: `server/index.ts` — it initializes databases, assembles the Elysia
app, serves `/api/*` routes + static UI, and starts the periodic issue detector.

```ts
// server/index.ts (abridged)
const app = new Elysia()
  .use(cors({ origin: allowlist, credentials: true }))
  .onError(globalErrorSanitizer)
  .onRequest(apiCacheControl + devLogging)
  .get('/health', () => ({ status: 'ok', timestamp: new Date().toISOString() }))
  .use(ingestRoutes)
  .use(authRoutes)
  .use(usersRoutes)
  .use(clientsRoutes)
  .use(reportsRoutes)
  .use(issuesRoutes)
  .get('/*', serveSpaOrFile)   // static + SPA fallback
app.listen(process.env.PORT || 4000)
```

### Repository layout (server-relevant)

```
fluxlog-portal/
├── server/
│   ├── index.ts                 # Elysia app assembly + static serving + detector loop
│   ├── db/
│   │   ├── init.ts              # DB init with retry + SQL migrations (MySQL + ClickHouse)
│   │   ├── mysql.ts             # mysql2 pool + Drizzle instance
│   │   ├── clickhouse.ts        # ClickHouse client + database creation
│   │   └── schema.ts            # Drizzle schema (portal_clients, portal_users, issue_tickets)
│   ├── middleware/
│   │   ├── auth.middleware.ts   # JWT sign/verify + user derivation (cookie/Bearer)
│   │   ├── rbac.middleware.ts   # checkRole / checkPermission
│   │   ├── rate-limit.ts        # in-memory sliding-window limiter + content-type helper
│   │   └── telemetry-security.ts# SDK ingest auth (api-key + project + origin)
│   ├── modules/
│   │   ├── auth/                # login/logout/me
│   │   ├── users/               # user CRUD
│   │   ├── clients/             # SDK client registration + key management
│   │   ├── ingest/              # diagnostics + action-log ingestion
│   │   ├── issues/              # issue tickets + automated detector
│   │   └── reports/             # dashboard analytics queries
│   └── tests/security.test.ts   # bun:test unit tests (origin matching, mapper, rate limit)
├── migrations/
│   ├── mysql/                   # versioned MySQL DDL/DML
│   └── clickhouse/              # ClickHouse DDL (001_init.sql + legacy ALTERs)
├── ui/                          # Preact SPA (see UI guide)
└── docs/                        # guides, reviews, research
```

---

## 2. Request lifecycle

Every request flows through the app in this order:

1. **CORS** (`@elysiajs/cors`): explicit allowlist from `PORTAL_CORS_ORIGINS`
   (defaults `http://localhost:4000`, `http://localhost:5173`,
   `http://localhost:4001`). Requests with no `Origin` (curl, SDK in Node) pass.
   `credentials: true` enables the auth cookie cross-origin.
2. **`onRequest`**: `/api/*` responses get `Cache-Control: no-store`, `Pragma:
   no-cache`, `Expires: 0`. In development every API request is logged.
3. **Route handling** with per-route middleware (auth/RBAC/telemetry).
4. **`onError` global sanitizer**: maps `NOT_FOUND` → 404, `VALIDATION` → 400,
   everything else → 500, returning a generic `{ status: 'error', message }`
   envelope (raw `error.message` is logged server-side only).

```ts
// server/index.ts — global error sanitizer
.onError(({ code, error, set }) => {
  console.error(`[Server Error] Code: ${code} -`, error instanceof Error ? error.message : error)
  if (code === 'NOT_FOUND') { set.status = 404; return { status: 'error', message: 'Not Found' } }
  set.status = code === 'VALIDATION' ? 400 : 500
  return { status: 'error', message: code === 'VALIDATION' ? 'Validation failed' : 'Internal Server Error' }
})
```

### The response envelope

Every API route returns the same envelope so the UI can rely on a single shape:

```ts
{ status: 'success', data: <payload> }        // 2xx with data
{ status: 'success', message: '...' }         // 2xx without data
{ status: 'error', message: '...' }           // 4xx/5xx
```

The UI's `apiRequest` returns `data` when present, otherwise the whole body.

---

## 3. Startup & database layer

### `server/db/mysql.ts`

Builds a `mysql2` pool (default `localhost:3306`, `root/root`) and a Drizzle
instance bound to the schema. `ensureMysqlDatabase()` creates the database if
missing (tolerated when it already exists).

```ts
const pool = mysql.createPool({ ...dbConfig, database: dbName, connectionLimit: 10 })
export const db = drizzle(pool, { schema, mode: 'default' })
```

### `server/db/init.ts`

`initializeDatabases()` (called once at boot) is resilient to databases that are
still starting:

1. **MySQL**: retries (15 × 2 s) `ensureMysqlDatabase` + pool ping, then runs
   `migrations/mysql/*.sql` in filename order. Applied files are recorded in a
   `schema_migrations` table; tolerated MySQL "already exists" errors
   (`ER_DUP_FIELDNAME`, `ER_TABLE_EXISTS_ERROR`, `ER_DUP_KEYNAME`) keep old
   installs compatible.
2. **ClickHouse**: retries `ping()`, ensures the database, then runs
   `migrations/clickhouse/001_init.sql` plus idempotent legacy `ALTER TABLE`
   statements (new columns, TTL `90 DAY`).

> The migration splitter splits SQL on `;` — migration files must be **DDL-only**
> (no semicolons inside string literals).

### Schemas

- **MySQL (`server/db/schema.ts`)**: `portal_clients` (name, `tenant_id`,
  `api_key`, `is_active`, `allowed_origins`), `portal_users` (email,
  `password_hash`, role enum `ADMIN|DEVELOPER|TESTER`, permissions JSON-as-text),
  `issue_tickets` (ticket_key, title, tenant_id, error_key, event_type, severity,
  status, assigned_to, occurrence_count, session_id, timestamps).
- **ClickHouse (`migrations/clickhouse/001_init.sql`)**: `diagnostic_events` —
  `LowCardinality` tenant/event/browser, `DateTime64(3)` timestamps,
  `DoubleDelta` codec on timestamp, monthly `PARTITION BY`, `ORDER BY
  (tenant_id, timestamp, event_type)`, 90-day TTL. `action_logs` for audit events.

---

## 4. Middleware

### 4.1 Auth (`server/middleware/auth.middleware.ts`)

- **Secret**: `JWT_SECRET`. In production a missing secret **throws** at boot
  (fail-fast); in development it falls back to an explicitly-insecure
  dev-only secret (with a warning). The documented `.env.example` placeholder
  value is also rejected at boot. Change `.env` before any real deployment.
- **Token**: `jwt.sign(payload, secret, { expiresIn: '24h' })` where payload =
  `{ id, email, role, permissions, ver, tenantId }`.
- **`ver` claim (S4):** `token_version` is stamped on the JWT. On every
  authenticated request the middleware re-checks the user against MySQL (60 s
  cache): a missing/deactivated user or a `ver` mismatch (role, permission,
  `is_active`, or password change) invalidates the token → forced re-login.
- **Derivation**: `authMiddleware` reads the `portal_token` HttpOnly cookie
  first, then falls back to `Authorization: Bearer <token>`. Invalid/missing →
  `{ user: null }`; every route is responsible for its own `user` guard.

```ts
// server/middleware/auth.middleware.ts (abridged)
export const authMiddleware = (app: any) =>
  app.derive(({ headers, cookie }: any) => {
    let token = cookie?.portal_token?.value
    if (!token) {
      const authHeader = headers['authorization']
      if (authHeader && authHeader.startsWith('Bearer ')) token = authHeader.substring(7)
    }
    if (!token) return { user: null }
    return { user: verifyToken(token) }
  })
```

### 4.2 RBAC (`server/middleware/rbac.middleware.ts`)

- `checkRole(user, [...roles])` — role membership gate (returns `false` for null user).
- `checkPermission(user, perm)` — `ADMIN` bypasses all checks **except**
  `view_passwords` (that one is permission-only, so even admins don't see raw API
  keys unless explicitly granted). Otherwise requires `perms.includes(perm)`.

### 4.3 Rate limiting (`server/middleware/rate-limit.ts`)

In-memory sliding-window limiter. The client key is derived per-request (S3):
`cf-connecting-ip` → `x-real-ip` → **rightmost** `x-forwarded-for` value
(proxy-appended, so direct forgery of the left values cannot rotate buckets) →
a fixed `'local'` fallback (no shared "unknown" bucket). Exports:

- `loginRateLimiter` — 10 req/min (used on `/auth/login`).
- `ingestRateLimiter` — 600 req/min (used on SDK sync endpoints).
- `isJsonContentType(request)` — rejects non-JSON bodies.

> Deployment note: production should sit behind a proxy that sets `cf-connecting-ip`
> or `x-real-ip`, so the per-client key is not attacker-controlled.

### 4.4 Telemetry security (`server/middleware/telemetry-security.ts`)

Guards the SDK ingest endpoints. `authorizeTelemetryUpload(apiKey, projectId,
origin)`:

1. Looks up the client by `apiKey` in MySQL (parameterized via Drizzle) and caches
   `{ tenantId, isActive, allowedOrigins }` for 5 minutes.
2. Rejects inactive clients (403), keys whose `tenantId` doesn't match the
   `x-project-id` (403), and origins not in the client's `allowedOrigins` (403).

Origin matching (`isOriginAllowed`) supports `*`, exact origins, and `*.domain`
wildcards with a **domain-boundary check** (`hostname.endsWith('.' + domain)` —
never matches `badexample.com`). The `isSecureTelemetry` macro wires the check
into any route that sets `isSecureTelemetry: true`.

```ts
// server/middleware/telemetry-security.ts
export function isOriginAllowed(origin: string, allowed: string): boolean {
  const allowedEntry = allowed.trim().toLowerCase()
  if (allowedEntry === '*') return true
  if (allowedEntry.startsWith('*.')) {
    const domain = allowedEntry.substring(2)
    try {
      const hostname = new URL(origin).hostname.toLowerCase()
      return hostname.endsWith('.' + domain)
    } catch { return false }
  }
  return origin.trim().toLowerCase() === allowedEntry
}
```

> Note: when a client is updated/revoked, the 5-minute cache is not invalidated —
> see the code review.

---

## 5. Modules & endpoints reference

All routes are under `/api/v1`. Unless noted, `authMiddleware` is applied and each
handler must self-guard on `user`.

### 5.1 Auth — `modules/auth/auth.routes.ts`

| Method | Path | Guards | Description |
|---|---|---|---|
| POST | `/api/v1/auth/login` | `loginRateLimiter` (429), JSON content-type (415) | Validates credentials, sets `portal_token` HttpOnly cookie (24 h, `sameSite=lax`, `secure` in prod) |
| POST | `/api/v1/auth/logout` | — | Clears the cookie (`maxAge: 0`) |
| GET | `/api/v1/auth/me` | user present (401) | Returns the JWT payload (`{ id, email, role, permissions }`) |

Login collapses unknown-user, deactivated-account and bad-password into one
message (`Invalid email or password`) to prevent user enumeration.

```ts
// server/modules/auth/auth.routes.ts — cookie set on login
set.cookie = {
  portal_token: {
    value: result.token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 86400,
    sameSite: 'lax',
  },
}
```

### 5.2 Users — `modules/users/users.routes.ts`

| Method | Path | Guards |
|---|---|---|
| GET | `/api/v1/users` | auth + `user` present (401) |
| POST | `/api/v1/users` | auth + `checkPermission(user,'manage_users')` |
| PATCH | `/api/v1/users/:id` | auth + `checkPermission(user,'manage_users')` |
| DELETE | `/api/v1/users/:id` | auth + `checkPermission(user,'manage_users')` (self-delete blocked) |

- `GET /` returns the **full** list (incl. `role`, `permissions`) to
  `manage_users` holders; everyone else gets a redacted `{ id, email }` list.
- `PATCH` supports `email`, `role`, `permissions`, `password` (regex-validated),
  `is_active`, `tenant_id`; passwords are re-hashed with **bcrypt cost 10**.
- **Admin guards (S6):** only an ADMIN may create/modify/delete ADMIN accounts or
  grant the ADMIN role; demoting/deactivating the **last active admin** is
  rejected. `auth-affecting` changes (role, permissions, active, password, tenant)
  bump `token_version`, invalidating existing JWTs (S4).
- `createUser` generates a random default password
  (`randomBytes(8).toString('hex') + 'A1!'`), hashes it, and returns it in the
  response once; the user is flagged `must_change_password` (S8).
- Errors are sanitized — internal details are logged, generic messages returned.

### 5.3 Clients — `modules/clients/clients.routes.ts`

| Method | Path | Guards |
|---|---|---|
| GET | `/api/v1/clients` | auth + `checkRole(user, ['ADMIN','DEVELOPER','TESTER'])` |
| POST | `/api/v1/clients` | auth + `checkPermission(user,'manage_clients')` + body schema (`name`, `tenantId` required, `allowedOrigins` optional) |
| PUT / PATCH | `/api/v1/clients/:id` | auth + `checkPermission(user,'manage_clients')` + body schema (`isActive`, `allowedOrigins`) |

- **API keys** are generated as `flux_live_${crypto.randomBytes(16).toString('hex')}`
  (128-bit CSPRNG).
- The raw key is only returned when the actor holds `view_passwords`; otherwise
  `maskApiKey` returns `first14 + '••••••••' + last4`.
- **Redaction (S12):** non-admin users only see `{ id, name, tenantId, tenant_id,
  apiKey (masked), isActive }` — origin allowlists and creation metadata are
  withheld from the client list.
- `allowedOrigins` is a comma-separated list consumed by `telemetry-security`.
- **Cache invalidation (S5):** updating a client (deactivate/origins) immediately
  invalidates its telemetry-auth cache entry, so the change takes effect at once
  (`PATCH` was added as an alias — C2 — the dashboard UI uses it).

### 5.4 Ingest — `modules/ingest/ingest.routes.ts`

| Method | Path | Guards |
|---|---|---|
| POST | `/api/v1/monitoring/sync` | `isSecureTelemetry`, body schema, limits |
| POST | `/api/v1/ingest/diagnostics` | same (legacy alias) |
| POST | `/api/v1/ingest/actions` | `isSecureTelemetry`, action schema, limits |

`enforceIngestLimits` enforces, in order: JSON content-type (415) → ingest rate
limit 600/min (429) → `Content-Length` ≤ 2 MB (413).

The `diagnosticsSchema` (Elysia `t.Object`) is deliberately tolerant of both
snake_case and camelCase fields (e.g., `memoryMB`/`memory_mb`,
`durationMs`/`duration_ms`, `http_status`/`status`, `activeComponentsCount`/
`activeComponents`).

```ts
// server/modules/ingest/ingest.routes.ts (abridged)
.post('/monitoring/sync', async ({ body, request, telemetryCredentials, set }: any) => {
  const limit = enforceIngestLimits(request)
  if (!limit.allowed) { set.status = limit.status; return { status: 'error', message: limit.message } }
  const result = await IngestService.ingestDiagnostics(body as any, telemetryCredentials.projectId)
  set.status = 200
  return { status: 'success', message: 'Diagnostics ingested successfully', ingestedCount: result.count }
}, { isSecureTelemetry: true, body: diagnosticsSchema })
```

### 5.5 Issues — `modules/issues/issues.routes.ts`

| Method | Path | Guards |
|---|---|---|
| GET | `/api/v1/issues` | auth + `checkPermission(user,'view_issues')` |
| POST | `/api/v1/issues` | auth + `checkPermission(user,'create_ticket')` (manual title/tenant_id check) |
| PATCH | `/api/v1/issues/:id` | auth + ownership (ADMIN or assignee) + conditional perms |
| DELETE | `/api/v1/issues/:id` | auth + `checkPermission(user,'delete_ticket')` + ownership |

- PATCH: changing `status` requires `change_ticket_status`; `assigned_to` requires
  `assign_ticket`; `severity`/`title`/`description` require only assignment.
- **Null-user guard (S2):** unauthenticated PATCH/DELETE return **401**, not a 500.
- **Tenant scoping (S1):** non-admins are restricted to their own tenant
  (`resolveTenant`) in addition to assignment; admins may filter by any tenant.
- **Pagination (C6):** `GET /issues?page=&limit=` is wired through; limits are
  clamped to ≤ 100.
- Non-admin issue scoping is applied in the service (`assigned_to = ?`); metrics
  respect the same `status`/`severity`/`search` filters (C10).

### 5.6 Reports — `modules/reports/reports.routes.ts`

| Method | Path | Permission |
|---|---|---|
| GET | `/api/v1/reports/overview` | `view_overview` |
| GET | `/api/v1/reports/trends` | `view_overview` |
| GET | `/api/v1/reports/client-card` | `view_overview` |
| GET | `/api/v1/reports/diagnostics` | `view_diagnostics` |
| GET | `/api/v1/reports/errors` | `view_crash_center` |
| GET | `/api/v1/reports/session/:sessionId` | `view_session_replay` |
| GET | `/api/v1/reports/freezes` | `view_diagnostics` |
| GET | `/api/v1/reports/actions` | `view_action_logs` |
| GET | `/api/v1/reports/actions-snapshot` | `view_action_logs` |
| GET | `/api/v1/reports/error-occurrences` | `view_diagnostics` **or** `view_crash_center` |

All report queries are parameterized ClickHouse SELECTs (no string interpolation
of user input). Several accept `tenantId` and `page`/`limit` query params.

- **Tenant scoping (S1):** every endpoint derives the effective tenant from the
  user (`resolveTenant`) — non-admins can only read their own tenant's data.
- **`/reports/trends`** returns hour-bucketed
  `{ bucket, error_count, freeze_count, max_memory_mb }` for the Overview charts.
- **`/reports/client-card`** returns per-tenant
  `{ tenant_id, error_count, last_seen, sessions, max_memory_mb }` (24 h).
- **`/reports/actions-snapshot`** returns per-`(tenant, module, action)`
  `{ tenant_id, module, action, calls }` counts over 24 h.
- **Limit clamps (P3):** `errors`/`freezes`/`actions` limits are capped at 500.
- **Session replay (P4/C23):** returns `{ events, truncated }` (capped at 2000,
  `truncated: true` when cut off) and includes `tenant_id`/`browser`.
- **Occurrence counts (P1/C9):** the global occurrence map is bounded to the last
  24 h; `error-occurrences.totalCount` comes from a real COUNT query, not the
  200-row detail cap.

---

## 6. The diagnostics ingest pipeline

`IngestService.ingestDiagnostics` (`server/modules/ingest/ingest.service.ts`):

1. **Map** the payload with `buildDiagnosticsRows(payload, tenantIdHeader)` —
   a pure, exported function. It derives `tenant_id` (header → metadata → 
   `'unknown_tenant'`), `session_id` (`<tenant>_<startTime>`), `browser`,
   `screen`, `sync_trigger`; tolerates bad dates (falls back to now); reclassifies
   events with `status >= 400` or error content to `network_error` (unless already
   `error`); caps at `MAX_EVENTS_PER_SYNC = 2000`.
2. **Insert** rows into ClickHouse `diagnostic_events` (`JSONEachRow`).
3. **Trigger** `IssuesService.evaluateBatchForIngest(rows)` fire-and-forget for
   automated ticket evaluation.

```ts
// server/modules/ingest/ingest.service.ts (abridged)
static async ingestDiagnostics(payload: DiagnosticsPayload, tenantIdHeader?: string) {
  const rows = buildDiagnosticsRows(payload, tenantIdHeader)
  if (rows.length === 0) return { success: true, count: 0 }
  await clickhouse.insert({ table: 'diagnostic_events', values: rows, format: 'JSONEachRow' })
  IssuesService.evaluateBatchForIngest(rows).catch((e) => console.warn('Auto issue evaluation warning:', e.message || e))
  return { success: true, count: rows.length }
}
```

`ingestAction` inserts a single `action_logs` row (business audit log).

---

## 7. The automated issue detector

A background job (not on the request path) started in `server/index.ts`:

```ts
setTimeout(() => IssuesService.runDetectorIfDue().catch(...), 30_000)   // settle time
setInterval(() => IssuesService.runDetectorIfDue().catch(...), 5 * 60 * 1000)
```

`IssuesService.runDetectorIfDue` (`issues.service.ts`):

- Gated by an in-process `detectorRunning` flag and a MySQL `detector_state`
  watermark (min 5-minute interval between runs).
- **`evaluateBatchForIngest(rows)`** — called after each ingest: dedupes
  memory-leak/freeze signals in-process, and counts **errors per key from the
  current batch only** (C7 — no 24 h window, so occurrence counts never inflate),
  then calls `createOrIncrementIssue` (threshold ≥ 3 per batch).
- **`syncHistoricalIssues`** — watermark-incremental backfill with a **60 s
  overlap** and per-ticket `last_scanned_ts` (C8): overlapping/backdated events
  are counted exactly once; groups are processed in timestamp order and the
  watermark advances only past **successfully processed** groups (a failure stops
  the pass and is re-scanned next run). The first run is bounded to the last 30
  days and each query is `LIMIT`-capped (P2). Uses `isCriticalEvent` for severity
  (C13, shared with the batch path).
- Tickets are upserted by `error_key`; a MySQL named lock (`GET_LOCK`, now
  checked — C12) guards the critical section; `occurrence_count` accumulates
  across sessions.

`createOrIncrementIssue` upserts into `issue_tickets` and returns the ticket key
(`ISSUE-<id+100>`).

---

## 8. Server ⇄ UI interaction

This is the contract the UI (see `docs/FLUXLOG-PORTAL-UI-GUIDE.md`) relies on.

### 8.1 What the server serves

- **`/api/v1/*`** — JSON API (envelope `{ status, message?, data? }`).
- **`/*`** — static files from `ui/dist`; unknown non-API paths fall back to
  `index.html` (SPA routing) with a path-traversal guard:

```ts
// server/index.ts — SPA catch-all (abridged)
.get('/*', async ({ path: reqPath, set }) => {
  if (reqPath === 'api' || reqPath.startsWith('api/')) { set.status = 404; return ... }
  const filePath = path.resolve(uiDistResolved, reqPath.replace(/^\/+/, '') || 'index.html')
  if (filePath !== uiDistResolved && !filePath.startsWith(uiDistResolved + path.sep)) {
    set.status = 404; return { status: 'error', message: 'Not Found' }
  }
  const file = Bun.file(filePath)
  if (await file.exists()) { set.headers['Cache-Control'] = 'public, max-age=3600'; return file }
  // SPA fallback with security headers:
  set.headers['Content-Type'] = 'text/html'
  set.headers['X-Content-Type-Options'] = 'nosniff'
  set.headers['X-Frame-Options'] = 'DENY'
  set.headers['Referrer-Policy'] = 'no-referrer'
  return indexFile
})
```

### 8.2 Authentication flow

1. UI POSTs `/api/v1/auth/login` → server validates and sets the **HttpOnly**
   `portal_token` cookie (never exposed to JS).
2. UI calls `/api/v1/auth/me` on boot to restore the session profile.
3. Every subsequent UI request is sent with `credentials: 'include'` so the cookie
   travels; the server derives the user in `authMiddleware`.
4. On `401`, the UI clears its local profile and redirects to `/login`.
5. `POST /api/v1/auth/logout` clears the cookie server-side.

### 8.3 The UI's API surface (endpoints the dashboard calls)

| UI page | Endpoints |
|---|---|
| Login | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| App shell | `GET /clients` (cached) |
| Overview | `GET /reports/overview`, `GET /reports/trends`, `GET /reports/client-card` |
| Issues | `GET /issues`, `POST /issues`, `PATCH /issues/:id`, `DELETE /issues/:id` |
| CrashCenter | `GET /reports/errors`, `GET /reports/error-occurrences` |
| DiagnosticLogs | `GET /reports/diagnostics` |
| SessionReplay | `GET /reports/session/:sessionId` |
| ActionLogs | `GET /reports/actions`, `GET /reports/actions-snapshot` |
| ClientManagement | `GET /clients`, `POST /clients`, `PATCH /clients/:id` |
| UserManagement | `GET /users`, `POST /users`, `PATCH /users/:id`, `DELETE /users/:id` |

All endpoints the UI calls are implemented (the former missing
`/reports/trends`, `/reports/client-card`, `/reports/actions-snapshot` were added,
and `PATCH /clients/:id` now exists — C1/C2).

### 8.4 Shared conventions

- JSON `Content-Type` on all bodies; the ingest endpoints additionally enforce
  content-type + rate + size limits.
- Time values are ISO strings; the server normalizes to ClickHouse
  `YYYY-MM-DD HH:mm:ss.SSS`.
- Field aliasing: server accepts both `snake_case` and `camelCase` in ingest; the
  UI reads both spellings defensively.

---

## 9. Configuration & deployment

| Env var | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | API + UI port |
| `JWT_SECRET` | dev-only fallback (prod: required) | Token signing secret |
| `MYSQL_HOST/PORT/USER/PASSWORD/DATABASE` | `localhost/3306/root/root/monitoring_portal` | MySQL |
| `CLICKHOUSE_HOST/USER/PASSWORD/DATABASE` | `…/monitoring_diagnostics` | ClickHouse |
| `PORTAL_CORS_ORIGINS` | `http://localhost:4000,5173,4001` | CORS allowlist |
| `NODE_ENV` | `development` | Production vs dev behavior (secure cookies, fail-fast JWT) |

- **Local dev:** `cp .env.example .env` → `bun install` → `bun run dev` (API) +
  `bun run ui:dev` (Vite). The server auto-runs migrations at boot.
- **Docker:** `scripts/start.sh` installs/checks MySQL + ClickHouse on the host
  and brings up the container (see the repo README).

---

## 10. Appendix

- **ClickHouse `diagnostic_events` columns:** timestamp, tenant_id, session_id,
  event_type, url, memory_mb, dom_nodes, duration_ms, element, text,
  error_message, error_stack, http_status, http_method, browser, screen,
  sync_trigger, active_components, raw_payload.
- **`action_logs` columns:** timestamp, tenant_id, user_id, action, module,
  entity, entity_id, payload, ip_address.
- **MySQL tables:** `portal_clients`, `portal_users` (+ `tenant_id`,
  `token_version`, `must_change_password` from migrations `005`/`006`),
  `issue_tickets` (+ `last_scanned_ts` from migration `007`),
  `schema_migrations`, `detector_state`.
- **Testing the server:** `bun test server/tests/security.test.ts` (origin
  matching, payload mapping, rate limiting). See the code review for the full
  required suite.

# FluxLog Portal — Senior Code Review

**Review date:** 2026-08-12 (fresh current-state pass)
**Scope:** `D:\Product\fluxlog-portal` — server (`server/`), UI (`ui/`), migrations, scripts, config
**Reviewer:** Senior Tech Lead review pass
**Companion documents:** `docs/FLUXLOG-PORTAL-SERVER-GUIDE.md`, `docs/FLUXLOG-PORTAL-UI-GUIDE.md`
**Prior report:** `docs/review-report-2026-08-12.md` (several findings already fixed — see §3)

This review covers **security, TypeScript/typing, performance, correctness,
test coverage, and code quality**, organized by those dimensions. Every finding
includes the required test cases to verify a fix. **No code was changed in this
pass** — the roadmap records the fix order.

---

## 1. Executive summary

The portal is a genuinely well-built application. The stack is idiomatic (Bun +
Elysia, Drizzle + MySQL, ClickHouse with proper codecs/partitioning, Preact SPA),
the security posture is **far above average** for a first version: explicit CORS
allowlist, JWT with a production fail-fast, bcrypt, RBAC with granular
permissions, API-key + project-id + origin allowlist on ingest with a cache,
parameterized SQL everywhere, a path-traversal guard on static serving, an error
sanitizer, and a real unit test file. Several findings from the earlier report
(path traversal, CORS reflection, login backdoor, detector-on-request-path) are
already fixed in the current code.

The issues that remain fall into a few clusters:

1. **Authorization gaps** — the reports module has **no per-user tenant
   scoping** (any `view_diagnostics` holder can read every tenant's raw
   payloads), and unauthenticated `PATCH`/`DELETE /issues/:id` crash with a 500
   instead of returning 401.
2. **The UI and server contracts have drifted** — three endpoints the UI calls
   don't exist (`/reports/trends`, `/reports/client-card`,
   `/reports/actions-snapshot`), and the UI uses `PATCH /clients/:id` while the
   server registers `PUT /clients/:id`. This is the single biggest source of
   "the portal looks broken" today (Overview, ActionLogs, ClientManagement).
3. **Occurrence-count inflation + watermark detector** can produce wrong ticket
   counts and permanently skip out-of-order events.
4. **Performance** — multiple unbounded full-table ClickHouse scans per request
   and per detector run.
5. **Typing is effectively off** — every Elysia handler is `any`, and the UI runs
   without `strict`, so the class of bugs that types would catch (null-user
   crash, PATCH/PUT mismatch) ship silently.
6. **Test coverage** — one good unit file (`security.test.ts`) but **no
   endpoint/integration tests, no detector tests, and zero UI tests**.

| Severity | Count |
|---|---|
| P1 — High | 6 |
| P2 — Medium | 12 |
| P3 — Low | 27 |

---

## 2. What's already good

- **Telemetry ingest auth** — `telemetry-security.ts`: API key + project-id +
  origin allowlist, 5-min cache, boundary-safe `*.domain` matching, unit-tested.
- **SQL injection posture** — all queries parameterized (Drizzle or
  `?`-placeholders); no user input is string-interpolated into SQL.
- **Path traversal** — `server/index.ts:86-92` resolves then verifies the file is
  inside `ui/dist`.
- **CORS** — explicit allowlist, never reflects arbitrary origins, `credentials: true`.
- **Login hardening** — rate limited (10/min/IP), content-type checked, generic
  error message (no user enumeration), HttpOnly `sameSite=lax` cookie.
- **Secrets** — bcrypt(10) hashing, 128-bit CSPRNG API keys, keys masked unless
  `view_passwords`.
- **Error sanitizer** — generic client-facing messages, raw details logged only.
- **Resilience** — DB init with retry + idempotent migrations + tolerated
  "already exists" errors; detector moved off the request path to a scheduled job.
- **ClickHouse design** — `LowCardinality`, `DateTime64(3)` + `DoubleDelta`,
  monthly partitioning, sort key matching real queries, 90-day TTL.
- **Unit tests exist** — `server/tests/security.test.ts` (origin matching,
  payload mapping, rate limiting).

---

## 3. Already fixed since the prior review-report

| Prior finding | Current status |
|---|---|
| CRITICAL-1 hardcoded login backdoor | ✅ Removed — `auth.service.ts` uses real `bcrypt.compare`; login collapses all failures to one message |
| CRITICAL-2 local file disclosure via SPA catch-all | ✅ Fixed — path-traversal guard in `server/index.ts:86-92` |
| CRITICAL-3 subdomain wildcard bypass | ✅ Fixed — `isOriginAllowed` uses `hostname.endsWith('.' + domain)` |
| HIGH-1 CORS reflection | ✅ Fixed — explicit allowlist + `credentials: true` |
| HIGH-3 unbounded ingest | ✅ Mostly — 2 MB body cap + rate limit + `Content-Type` check; `t.Any()` payload field remains |
| `syncHistoricalIssues()` on every `GET /issues` | ✅ Fixed — moved to a scheduled 5-min job |
| Raw `err.message` to clients | ⚠️ Partially fixed — global sanitizer helps, but several module-level catches still leak |

---

## 4. Security & vulnerabilities

### S1 [P1] Cross-tenant data exposure in the reports module
- **Location:** `server/modules/reports/reports.routes.ts:16-78`; `reports.service.ts:99, 122, 162, 209`.
- **Description:** Every reports endpoint trusts a client-supplied `tenantId`
  query param or none at all. A user holding `view_diagnostics`/`view_crash_center`
  can pass any `tenantId` (or omit it) and read **every tenant's** `raw_payload`,
  `error_stack`, session timelines, and action-log `payload`/`ip_address`. Unlike
  `issues` (which scopes non-admins via `assigned_to`), reports have **no
  per-user tenant isolation**.
- **Required tests:**
  - Tenant A user with `view_diagnostics` requests `?tenantId=B` → 403 (or filtered
    to A only).
  - Omitted `tenantId` → results restricted to the user's tenants (not all).
  - A user without `view_action_logs` cannot read `action_logs` payloads.
  - Regression: ADMIN still sees all tenants.

### S2 [P1] Unauthenticated `PATCH`/`DELETE /api/v1/issues/:id` → 500 instead of 401
- **Location:** `server/modules/issues/issues.routes.ts:81, 141`.
- **Description:** When `user` is `null` (no/invalid token), the ownership check
  `user?.role !== 'ADMIN' && ticket.assigned_to !== user.id` evaluates the second
  operand and throws `TypeError: Cannot read properties of null`. Result: an
  unauthenticated request gets a 500 instead of 401/403.
- **Required tests:**
  - `PATCH /issues/1` with **no** token → 401/403, not 500.
  - `DELETE /issues/1` with no token → 401/403, not 500.
  - Authenticated non-owner → 403 (existing behavior preserved).

### S3 [P2] Rate limiter is spoofable and shares an `'unknown'` bucket
- **Location:** `server/middleware/rate-limit.ts:28-29`.
- **Description:** The client IP is taken from the **first `x-forwarded-for`
  value**, which clients can set directly (no trusted proxy strips it). An
  attacker can rotate XFF to bypass the 10/min login cap, or (worse) all requests
  without XFF share a single `'unknown'` bucket — one noisy client can exhaust the
  shared login/ingest limit for everyone.
- **Required tests:**
  - Two requests with different forged XFF values from the same socket both count
    against the same client when a trusted proxy header is present.
  - Requests without XFF must not share a global bucket (use a hash of the real
    peer address or `cf-connecting-ip`).
  - Existing window-reset + per-IP isolation tests still pass.

### S4 [P2] Stale JWTs — deactivated/demoted users keep access for up to 24 h
- **Location:** `server/middleware/auth.middleware.ts:24`; `server/modules/auth/auth.service.ts:35-40`.
- **Description:** `role` and `permissions` are baked into the signed token.
  Disabling a user, demoting a role, or revoking permissions (users PATCH) does
  **not** invalidate existing tokens; the user keeps full access until expiry.
- **Required tests:**
  - Disable a user → their existing token is rejected on the next request
    (server re-checks `is_active`/version on `authMiddleware` or a `jti` denylist).
  - Demote a role → the user's next request reflects the new role (no stale
    permissions from the token).

### S5 [P2] Revoked client API keys accepted for up to 5 minutes
- **Location:** `server/middleware/telemetry-security.ts:41-47` (`invalidateTelemetryCache` declared but **never called**).
- **Description:** After `PUT /clients/:id` deactivates a client or changes its
  origins, the cached telemetry decision stays valid for up to 5 minutes.
- **Required tests:**
  - Deactivate a client → the very next `/monitoring/sync` with that key is
    rejected (cache invalidated on `PUT`).
  - Changing `allowedOrigins` takes effect immediately.

### S6 [P2] `users` PATCH allows self-demotion and editing other admins
- **Location:** `server/modules/users/users.routes.ts:44-65`.
- **Description:** Any `manage_users` holder can change any user's `role`/`password`
  including their own and other admins' — e.g., demote every admin to lock the
  team out, or reset an admin's password. There is no "cannot modify self or the
  last admin" guard (DELETE has a self-guard; PATCH has none).
- **Required tests:**
  - A user cannot demote themselves from ADMIN (or a "last admin" invariant
    holds).
  - Non-admin `manage_users` cannot change another ADMIN's role/password.
  - Changing own password/role still allowed with constraints.

### S7 [P2] Public default admin credential in migrations + README
- **Location:** `migrations/mysql/001_init.sql` + `002_fix_admin_seed.sql`; `README.md:22`.
- **Description:** The seed admin (`admin@rohit.com` / `admin123` in the README,
  plaintext documented in migrations) is public knowledge. Login is rate-limited,
  but a forgotten default credential is the classic foothold.
- **Required tests:**
  - First-boot with a fresh DB forces a password change for the seeded admin (or
    the default is generated/random).
  - A secrets scan finds no plaintext `admin123` in committed code/migrations.

### S8 [P3] New-user default password returned in plaintext over the API
- **Location:** `server/modules/users/users.service.ts:27, 36`.
- **Description:** `createUser` generates `randomBytes(8).toString('hex') + 'A1!'`
  (~32 bits entropy + constant suffix), hashes it, but returns the **plaintext**
  in the HTTP response, with no forced-change flag.
- **Required tests:** the plaintext is shown once via a one-time URL/flag and the
  user is forced to change it on first login; the API response does not carry the
  plaintext in normal flow.

### S9 [P3] Raw `err.message` leaked to clients in module-level catches
- **Location:** `clients.routes.ts:58`; `users.routes.ts:41, 63, 81`; `issues.routes.ts:59, 115`.
- **Description:** Several handlers return `err.message || ...` to the client
  (e.g., duplicate `tenant_id` → raw DB error). The global sanitizer only covers
  Elysia-level errors.
- **Required tests:** each of these endpoints returns a generic message and logs
  the detail server-side; duplicate-key and invalid-enum scenarios verified.

### S10 [P3] Weak dev JWT fallback + known secret in `.env.example`
- **Location:** `server/middleware/auth.middleware.ts:14`; `.env.example`.
- **Description:** Without `JWT_SECRET` in dev, a well-known fallback is used
  (`dev-only-insecure-secret...`). Production fails fast (good), but the
  `.env.example` value `change-this-to-a-long-random-secret-string` invites
  copy-paste deployment with a known secret.
- **Required tests:** a guard rejects the `.env.example` placeholder secret even
  when `NODE_ENV=production`; docs warn.

### S11 [P3] Weak MySQL default credentials
- **Location:** `server/db/mysql.ts:9-10`.
- **Description:** `MYSQL_USER`/`MYSQL_PASSWORD` default to `root`/`root`. Fine for
  local dev; dangerous if the portal runs against a real MySQL without `.env`.
- **Required tests:** refuse to boot (or warn loudly) when connecting with default
  credentials outside `NODE_ENV=development`.

### S12 [P3] `GET /clients` metadata disclosure + status-code inconsistency
- **Location:** `server/modules/clients/clients.routes.ts:16-33`.
- **Description:** Any authenticated user (the only possible roles are the checked
  ones) sees `name`, `tenant_id`, `isActive`, `allowedOrigins` for every client
  (only the key is masked). Role failure returns 401 while permission failures
  return 403 — inconsistent.
- **Required tests:** non-admin users get a redacted client list (like `users`);
  role failure returns 403.

### S13 [P3] Ingest action payload is `t.Any()` (unbounded)
- **Location:** `server/modules/ingest/ingest.routes.ts:52`.
- **Description:** `payload: t.Optional(t.Any())` bypasses validation for the
  audit-log body; combined with the 2 MB cap this is bounded in size but not
  shape.
- **Required tests:** a payload with an oversized/odd `payload` is rejected or
  truncated per a documented policy.

---

## 5. TypeScript & typing

### T1 [P2] Every Elysia handler is typed `any`
- **Location:** all `server/modules/*/routes.ts` (e.g., `({ user, set }: any)`).
- **Description:** Typing the Elysia context as `any` discards Elysia's schema
  inference, so `UserPayload`, `body`, `query`, and `params` are never statically
  checked. This is the root cause class behind S2 (null-user crash) and C2
  (PATCH/PUT mismatch) — type-safe handlers would have caught both.
- **Required tests:** a typecheck gate (`tsc --noEmit`) on `server/`; handlers
  reference typed `{ user: UserPayload | null }` so a null-access is a compile
  error.

### T2 [P2] UI runs without `strict` and is `any`-heavy
- **Location:** `ui/tsconfig.app.json` (`strict` not set); `ui/src/api/client.ts:3`
  (`apiRequest<T = any>`); ~60 `(e: any)` handlers and `any[]` page state.
- **Description:** `noImplicitAny` is off, so the entire UI state layer is
  untyped. Contract drift between UI and server (C1/C2/C23) is invisible at
  compile time.
- **Required tests:** enable `strict` and add response/request types for every
  endpoint; the typecheck fails on `any` in page state.

### T3 [P3] Non-null assertions and ad-hoc casts
- **Location:** `ui/src/main.tsx:10` (`document.getElementById('app')!`);
  `Object.entries(...).map(([k, v]: any) => ...)` in `DiagnosticLogs.tsx:451`,
  `SessionReplay.tsx:425`.
- **Description:** Non-null assertions and tuple casts can throw at runtime if the
  DOM/entry shape changes.
- **Required tests:** guards instead of `!`; typed tuple destructuring.

### T4 [P3] `DiagnosticRow`/payload types are loose
- **Location:** `server/modules/ingest/ingest.service.ts:57-77`.
- **Description:** `DiagnosticRow` is used as a struct, but the ingest pipeline
  relies on `as any` casts (`body as any`, `telemetryCredentials` `any`).
- **Required tests:** typed Elysia schemas propagate to the service (`typeof
  diagnosticsSchema` static type).

---

## 6. Performance

### P1 [P2] `getGlobalOccurrenceMap` — full-table scan on every diagnostics/errors/replay request
- **Location:** `server/modules/reports/reports.service.ts:7-36, 99, 162, 209`.
- **Description:** A full-table `GROUP BY` over `diagnostic_events` (no time
  bound) runs on every `getAllDiagnostics`, `getErrors`, and `getSessionReplay`
  call — 2-3 scans per page load.
- **Required tests:** occurrence counts are bounded by a time window
  (e.g., 24 h) or computed once and cached; query plans show no unbounded scan.

### P2 [P2] `syncHistoricalIssues` — 3 unbounded GROUP-BY scans; first run scans full history
- **Location:** `server/modules/issues/issues.service.ts:495-575`.
- **Description:** Errors, memory leaks, and freezes each scan the whole
  `diagnostic_events` table with no `LIMIT`; the first run (`useSince=0`) is a
  full 90-day scan.
- **Required tests:** runs are chunked by time (e.g., 1-hour slices) with a
  progress watermark; a single run is bounded in rows.

### P3 [P2] Reports `limit` is uncapped
- **Location:** `reports.service.ts:186, 275, 313`.
- **Description:** `/reports/errors`, `/reports/freezes`, `/reports/actions` pass
  `limit` straight from the route (`Number(query?.limit) || default`) with no
  upper bound — a client can request `limit=999999999`.
- **Required tests:** `limit` is clamped to a max (e.g., 500); values above clamp
  silently.

### P4 [P3] Session replay is unbounded and un-indexed
- **Location:** `reports.service.ts:211-236`; `migrations/clickhouse/001_init.sql:27`.
- **Description:** `getSessionReplay` has no LIMIT (a large session returns the
  entire timeline) and `session_id` is not in the sort key, so every replay is a
  full scan.
- **Required tests:** replay is capped (e.g., 2000 events) with a "truncated"
  flag; a `session_id` secondary index or `ORDER BY (tenant_id, session_id,
  timestamp)` plan is used.

### P5 [P3] Sequential `createOrIncrementIssue` per group
- **Location:** `issues.service.ts:383-462`.
- **Description:** `evaluateBatchForIngest` awaits one MySQL round-trip per group
  sequentially; a large batch means many round-trips.
- **Required tests:** groups are processed in bounded batches (e.g., 50) or
  parallelized with the named-lock guard preserved.

### P6 [P3] Diagnostics selects heavy `raw_payload`
- **Location:** `reports.service.ts:122`.
- **Description:** `/reports/diagnostics` returns `raw_payload` (full event JSON)
  per row — heavy responses for the table view.
- **Required tests:** `raw_payload` is returned only for the detail view (or
  truncated); the list query omits it.

### P7 [P3] Unbounded `listClients` / `listUsers`
- **Location:** `clients.service.ts:7-20`; `users.service.ts:6-24`.
- **Description:** Both list endpoints return all rows with no pagination/limit.
- **Required tests:** pagination or a documented cap; large-tenancy pages are
  bounded.

### P8 [P3] Issues search uses `LOWER(col) LIKE '%q%'` (index-unsafe)
- **Location:** `issues.service.ts:104-108`.
- **Description:** The search predicate can't use an index — full scan per
  filtered list query.
- **Required tests:** search is bounded (min query length) or backed by a fulltext
  index; filtered queries keep acceptable plans.

### P9 [P3] UI recomputes occurrence maps every render
- **Location:** `ui/src/pages/CrashCenter.tsx:48-52`, `DiagnosticLogs.tsx:104-110`, `SessionReplay.tsx:63-71`.
- **Required tests:** `useMemo` on the map keyed by the data array; re-render
  count stable on filter change.

### P10 [P3] No memoization on derived UI data
- **Location:** `Overview.tsx:138-155` (`filteredClients`/`sortedClients`).
- **Required tests:** derived lists memoized; no recompute on unrelated state.

### P11 [P3] Empty-result masks backend failures
- **Location:** `reports.service.ts:33-35, 199-201, 247-249, 280-282, 318-320`;
  `issues.service.ts:178-188`.
- **Description:** Report queries return `{}`/`[]` on error, and `getIssues`
  returns an empty 200 — a broken ClickHouse looks identical to "no data".
- **Required tests:** an error path returns a non-2xx (or an explicit
  `error` flag) so the UI can distinguish down vs empty.

---

## 7. Correctness

### C1 [P1] UI calls three endpoints the server does not implement → pages always empty
- **Location:** `ui/src/pages/Overview.tsx:62-63` (`/reports/trends`,
  `/reports/client-card`); `ui/src/pages/ActionLogs.tsx:25` (`/reports/actions-snapshot`).
- **Description:** Both are inside `Promise.all`; the missing route rejects the
  promise, so Overview's charts and ActionLogs' entire page render empty with no
  error UI.
- **Required tests:** either implement the endpoints (recommended) or remove the
  calls; an E2E test asserts Overview charts and ActionLogs render real data with
  a seeded fixture.

### C2 [P2] `PATCH /clients/:id` vs server `PUT /clients/:id`
- **Location:** `ui/src/pages/ClientManagement.tsx:97, 115` vs
  `server/modules/clients/clients.routes.ts:71`.
- **Description:** The UI updates client origins/status with `PATCH`, but the
  server registers `PUT` — every update 404s. ClientManagement "update" is dead.
- **Required tests:** UI uses the registered verb; E2E: toggle active + save
  origins persists.

### C3 [P2] Rules-of-hooks violations in both modals
- **Location:** `ui/src/components/CreateIssueModal.tsx:25`,
  `ui/src/components/ErrorOccurrencesModal.tsx:22` (early `return null` before
  `useState`).
- **Description:** Hook count changes between renders (0 vs N). Every open/close
  resets all modal state (form fields, `loading`, data) and can desync hook
  indices — a real Preact/React footgun.
- **Required tests:** opening a modal preserves typed form state across a
  re-render; closing/reopening re-mounts cleanly; no hook-order warnings under
  Preact's dev checks.

### C4 [P2] Demoting an ADMIN keeps all permissions
- **Location:** `ui/src/pages/UserManagement.tsx:143-148, 203-205`.
- **Description:** When the role changes to ADMIN the UI sets the full permission
  set, but demoting to DEVELOPER keeps `editPermissions` untouched, which is then
  submitted verbatim — a demoted admin retains `manage_users`/`delete_ticket` etc.
- **Required tests:** demoting an admin clears (or re-derives) permissions before
  submit; the server also enforces that a demoted user's token re-checks perms
  (S4).

### C5 [P2] "Active Project" filter is dead state
- **Location:** `ui/src/context/FilterContext.tsx:13-15`; `ui/src/components/AppShell.tsx:25, 89-100`.
- **Description:** `activeTenant`/`timeRange` live in context but **no page reads
  them**; each page uses its own local `tenantFilter`. The project dropdown
  filters nothing.
- **Required tests:** selecting a project in the shell narrows the data on
  Overview/Issues/Diagnostics; the dropdown reflects the same value used by pages.

### C6 [P2] Issues pagination is dead
- **Location:** `server/modules/issues/issues.routes.ts:13-24`; `issues.service.ts:76-78`.
- **Description:** The route never reads `page`/`limit`, so `getIssues` always
  uses `page=1, limit=25`; clients can never reach page 2 despite `totalPages`.
- **Required tests:** `?page=2&limit=25` returns the next page; UI Next/Prev
  actually changes results.

### C7 [P1] Occurrence-count inflation in `evaluateBatchForIngest`
- **Location:** `issues.service.ts:437, 460, 228-234`.
- **Description:** For each batch, the grouped query counts **all** occurrences in
  the last 24 h for the key and passes that cumulative count to
  `createOrIncrementIssue`, which **adds** it to the existing ticket. The same
  error synced at t=0, t=10min, t=20min inflates the count ~3×.
- **Required tests:** two syncs of the same error 10 min apart → ticket count
  reflects 2 (not ~2×24h counts); a single sync with 5 occurrences → 5; no growth
  on a re-ingest of identical data (idempotency).

### C8 [P2] Watermark detector can permanently miss events
- **Location:** `issues.service.ts:480, 510, 594`; `ingest.service.ts:83-93`.
- **Description:** (a) The watermark advances to `max(timestamp)` of scan results
  even if `createOrIncrementIssue` throws for a group — those events are skipped
  forever. (b) The SDK client-stamps timestamps, so a late-flushed report can
  carry a timestamp older than the watermark and be skipped by `timestamp > since`.
  (c) Boundary split: a key with events before/after `since` can be counted
  twice-rare or split below the threshold.
- **Required tests:** failure during a group → watermark does not advance past it
  (retry); a backdated event still creates/updates a ticket; boundary keys are
  counted consistently.

### C9 [P2] `getErrorOccurrences` totalCount contradicts dailyBreakdown
- **Location:** `reports.service.ts:378, 386`.
- **Description:** `totalCount` is `occurrences.length` (capped at `LIMIT 200`),
  while `dailyBreakdown` is unbounded — a key with 500 occurrences reports
  `totalCount: 200`.
- **Required tests:** totalCount comes from a COUNT query (or is documented as
  "shown 200 of N"); the modal never shows fewer than the breakdown implies.

### C10 [P3] Issues metrics ignore filters
- **Location:** `issues.service.ts:137-162`.
- **Description:** The stats query applies only role+tenant, ignoring
  `status`/`severity`/`search` — `status=OPEN` still returns all-status totals.
- **Required tests:** metrics respect the same filters as the list.

### C11 [P3] `getIssueById` is unscoped and returns internal columns
- **Location:** `issues.service.ts:195-199`.
- **Description:** Returns `*` including internal fields; used only for ownership
  checks, so exposure is low, but it should project a minimal shape.
- **Required tests:** ownership checks use a projected `{ assigned_to }` query.

### C12 [P3] `GET_LOCK` return value unchecked; `detectorRunning` is per-process
- **Location:** `issues.service.ts:216, 22, 53`.
- **Description:** If `GET_LOCK` times out/fails, the critical section proceeds
  without mutual exclusion; the in-process boolean only guards a single instance.
- **Required tests:** lock failure aborts the section; multi-instance runs rely on
  the watermark/lock only.

### C13 [P3] Inconsistent severity classification between detector paths
- **Location:** `issues.service.ts:447-449` vs `:520`.
- **Description:** `evaluateBatchForIngest` treats `'Uncaught'` messages as
  critical; `syncHistoricalIssues` does not.
- **Required tests:** both paths classify the same input identically.

### C14 [P3] UI fetch races — stale responses can overwrite newer data
- **Location:** `ui/src/pages/Issues.tsx:55-79`, `DiagnosticLogs.tsx:39-70`, `CrashCenter.tsx:34-40`.
- **Required tests:** rapid filter changes resolve in order (AbortController or
  latest-wins guard); the shown data always matches the last request.

### C15 [P3] Stale CORS input on client switch
- **Location:** `ui/src/pages/ClientManagement.tsx:397` (`defaultValue`).
- **Description:** `defaultValue` isn't reapplied on re-render, so switching
  clients leaves the previous client's origins in the input until blur.
- **Required tests:** switching clients refreshes the origins field.

### C16 [P3] One-time DSN can be built from a masked key
- **Location:** `ui/src/pages/ClientManagement.tsx:77` vs `clients.routes.ts:46-47`.
- **Description:** If the actor lacks `view_passwords`, the registration response
  key is masked, but the UI builds the DSN from it and claims it's the one-time
  key.
- **Required tests:** the UI detects a masked key in the registration response and
  prompts for admin issuance instead of showing an unusable DSN.

### C17 [P3] `date.ts` assumes UTC by appending `'Z'`
- **Location:** `ui/src/utils/date.ts:9-10`, `Overview.tsx:34`.
- **Description:** `parseUTCDate`/`parseChDate` append `'Z'`, mis-parsing server
  timestamps that carry an offset or are already local.
- **Required tests:** timestamps with and without offsets render identically.

### C18 [P3] `RANGE_HOURS['15m'] = 1`
- **Location:** `Overview.tsx:17`.
- **Description:** The "15 minutes" option maps to 1 hour.
- **Required tests:** each option maps to its true duration (once trends is wired).

### C19 [P3] `localStorage` parse is not guarded
- **Location:** `ui/src/hooks/useAuth.ts:13-15`.
- **Description:** A corrupt `portal_user` value makes `JSON.parse` throw and crash
  the app at boot.
- **Required tests:** corrupt localStorage is handled (null user, no crash).

### C20 [P3] `apiRequest` parses JSON before checking status
- **Location:** `ui/src/api/client.ts:29`.
- **Description:** A non-JSON error (HTML error page/proxy 404) throws a
  `SyntaxError` instead of a surfaced message.
- **Required tests:** non-JSON error responses surface a readable error.

### C21 [P3] Toast timers are never cleaned on unmount
- **Location:** `ui/src/hooks/useToast.tsx:31-33`.
- **Required tests:** toasts don't fire after unmount (timer cleanup).

### C22 [P3] Error/empty states are inconsistently handled
- **Location:** all pages' `.catch((err) => console.error(...))`;
  `ui/src/components/States.tsx` `ErrorState` is never used.
- **Required tests:** every page renders an error state when a fetch fails, and an
  empty state when there is no data.

### C23 [P3] Session replay shows "Unknown"/"None" for tenant/browser
- **Location:** `reports.service.ts:213-227` (SELECT omits `tenant_id`, `browser`)
  vs `ui/src/pages/SessionReplay.tsx:73-75`.
- **Required tests:** the replay SELECT returns `tenant_id`/`browser`; the UI
  renders them.

### C24 [P3] AppShell client dropdown is stale after registering a client
- **Location:** `ui/src/components/AppShell.tsx:29-35`; `ClientManagement.tsx:86`.
- **Description:** `invalidateClients()` resets the module cache, but AppShell
  fetched once and won't refetch → new clients missing until reload.
- **Required tests:** after registering a client, the shell dropdown refreshes.

### C25 [P3] Catch-all route renders Login for unknown paths
- **Location:** `ui/src/app.tsx:90-93`.
- **Description:** Any unknown path (e.g., a typo) shows the login page even when
  authenticated.
- **Required tests:** unknown paths show a 404 page (and don't unmount the shell).

### C26 [P3] Reload-on-`pageshow` loses state and double-loads on bfcache
- **Location:** `ui/src/app.tsx:17-25`.
- **Required tests:** bfcache restore doesn't hard-reload (or reload only when
  session data is stale).

---

## 8. Test coverage — current state & required suite

### Current state

| Area | Status | Notes |
|---|---|---|
| `server/tests/security.test.ts` | ✅ Good | `isOriginAllowed`, `buildDiagnosticsRows`, rate limiter, `isJsonContentType` |
| Auth / login / cookie | ❌ None | No route-level tests |
| RBAC / permissions per endpoint | ❌ None | S1/S2/S6/S12 uncovered |
| Ingest pipeline E2E (schema→mapper→ClickHouse→issues) | ❌ None | |
| Issue detector (`runDetectorIfDue`, batch, historical, watermark) | ❌ None | C7/C8 uncovered |
| Reports queries | ❌ None | P1/P3/P4/P11 uncovered |
| UI (all pages/components) | ❌ None | No test framework in `ui/` |
| Typecheck / lint / CI | ❌ Partial | `typecheck` script exists; no CI, no UI lint/strict |

### Required test suite

**Server — `bun:test` (extend `server/tests/`):**
1. `auth.test.ts` — login success/bad-password/deactivated (all → same message),
   cookie attributes (httpOnly, secure in prod, sameSite, maxAge), logout clears,
   `/me` with/without token, JWT expiry.
2. `rbac.test.ts` — table-driven: every route × roles × permissions, including
   the null-user cases (S2), admin demotion (S6), tenant scoping (S1), client
   list redaction (S12).
3. `ingest.test.ts` — schema validation (snake/camel aliases), 415/429/413 limits,
   `MAX_EVENTS_PER_SYNC` cap, `toClickhouseTime` fallbacks, reclassification,
   action ingest, revoked-key rejection after cache invalidation (S5).
4. `issues.test.ts` — create/increment idempotency + no inflation (C7),
   watermark retry-on-failure + backdated events (C8), boundary counting,
   pagination (C6), metrics-with-filters (C10), lock-failure behavior (C12),
   severity parity (C13), unscoped ownership projection (C11).
5. `reports.test.ts` — tenant scoping (S1), limit clamping (P3), occurrence
   count == breakdown (C9), error-vs-empty distinction (P11), session replay
   fields (C23) + cap (P4).
6. `rate-limit.test.ts` — XFF spoofing (S3), shared-bucket regression (S3),
   existing window/isolation tests kept.
7. `static.test.ts` — SPA fallback, traversal attempts (regression), security
   headers, `/api/*` 404 (not SPA shell).
8. `detector.integration.test.ts` — a full ingest → detector → ticket flow with a
   seeded ClickHouse fixture (or mocked client).

**UI — vitest + @testing-library/preact (new `ui/tests/`):**
9. `apiRequest` — envelope unwrap, 401 redirect, non-JSON error (C20).
10. `useAuth` — corrupt localStorage (C19), login/logout, hasPermission parity.
11. `ClientManagement` — PATCH→PUT fix (C2), masked-key DSN warning (C16), CORS
    input refresh (C15), copy behavior.
12. `CreateIssueModal`/`ErrorOccurrencesModal` — hook-order stability (C3),
    preserved form state, empty-count rendering ("0 Occurrences").
13. `UserManagement` — demote-admin clears permissions (C4).
14. `Overview`/`ActionLogs` — render real data once endpoints exist (C1);
    error vs empty states (C22).
15. `Issues` — pagination actually pages (C6), latest-wins fetch race (C14).
16. `AppShell` — project filter drives page data (C5), client dropdown refresh
    (C24).
17. `SessionReplay`/`date.ts` — timestamp parsing (C17), tenant/browser render (C23).

**E2E / CI:**
18. A smoke test boots the server + built UI, logs in, and asserts Overview,
    Issues, Clients load with seeded data.
19. CI workflow: `bun test`, `bunx tsc --noEmit -p tsconfig.json` +
    `ui` typecheck (with `strict` once enabled), UI lint, build.
20. Secrets scan (gitleaks/`rg`) for `admin123`, `[a-z0-9]{32,}` patterns (S7/S10).

---

## 9. Code quality & maintainability

- **Dead code:** `ui/src/components/Layout.tsx`, `StatCard.tsx`, `TimelineCard.tsx`,
  `app.css`, and the unused `preact-router` dependency.
- **Inconsistent status codes:** role failures return 401 while permission
  failures return 403 (clients/issues).
- **UI accessibility:** modals lack `role="dialog"`/focus trap/`aria-labelledby`;
  icon-only buttons use `title` not `aria-label`; sortable headers are non-button
  `<th>`; search inputs lack labels.
- **Error handling:** most `.catch` handlers only `console.error`; the `ErrorState`
  component is never used.
- **No UI lint/format config** (the repo root has eslint devDeps for the server
  but no committed lint workflow).
- **Dev-mode API breakage:** Vite has no proxy and no `VITE_API_BASE` default, so
  `ui:dev` 404s on API calls unless the var is exported.

---

## 10. Prioritized roadmap

### Fix first — correctness & authorization (data integrity / authz)
1. **C1** — implement (or remove) `/reports/trends`, `/reports/client-card`,
   `/reports/actions-snapshot` → Overview/ActionLogs work again.
2. **S1** — per-user tenant scoping on all reports endpoints.
3. **S2** — null-user guard on issues PATCH/DELETE (401/403, not 500).
4. **C7 / C8** — occurrence-count fix + watermark retry/backdated handling.
5. **C2** — align UI PATCH vs server PUT on `/clients/:id`.

### Fix second — security hardening
6. **S3** — trusted-proxy XFF handling + per-peer bucket.
7. **S4 / S5** — JWT invalidation on deactivate/demote; telemetry cache
   invalidation on client update.
8. **S6 / S7 / S8** — self/last-admin guards; force password change; don't return
   plaintext default passwords.
9. **S9 / S10 / S11 / S12 / S13** — generic error messages, secret guards, client
   redaction, payload validation.

### Fix third — performance
10. **P1 / P2** — bound the occurrence map + historical detector scans by time
    and chunk.
11. **P3 / P4** — clamp report limits; cap + index session replay.
12. **P5–P8** — batch issue evaluation, omit heavy fields, paginate lists, fix
    search.
13. **P9–P11** — UI memoization + distinguish errors from empty.

### Fix fourth — typing & tests
14. **T1 / T2** — type Elysia handlers; enable UI `strict`; add API types.
15. **C3–C6, C9–C26** — the remaining UI bugs (modals, demotion, filter,
    pagination, races, dates).
16. Implement the §8 test suite + CI + secrets scan.

---

## 11. Appendix — verified facts

- **Server:** Elysia app on `:4000`; modules auth/users/clients/ingest/issues/
  reports; middleware auth/RBAC/rate-limit/telemetry-security; Drizzle+MySQL and
  ClickHouse; `server/tests/security.test.ts` exists and passes.
- **UI:** Preact 10 + Vite + Tailwind v4 + wouter + ApexCharts; cookie auth;
  `apiRequest` envelope handling; `getClients` module cache.
- **Known UI↔server contract gaps:** missing `/reports/trends`,
  `/reports/client-card`, `/reports/actions-snapshot`; `PATCH` vs `PUT` on
  `/clients/:id`; `overview?minutes` and `issues?page/limit` ignored;
  session-replay missing `tenant_id`/`browser`.

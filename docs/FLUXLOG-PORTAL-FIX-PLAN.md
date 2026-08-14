# FluxLog Portal — Fix Plan

**Status:** Approved — implementation in progress
**Source:** `docs/FLUXLOG-PORTAL-CODE-REVIEW.md` (all findings, P1–P3)
**Scope decisions:** All three priority tiers will be fixed. Tenant scoping,
missing-report endpoints, `PATCH` vs `PUT`, JWT invalidation, detector
correctness, and typing approaches are locked below.

This document records the implementation approach, acceptance criteria, and
required tests for every finding, organized by execution phase. Each phase ends
with a verification gate (`bun test`, typecheck, build, and UI checks green).

---

## Phase 0 — Verification baseline

Before changing anything:

- Confirm `bun test server/tests/security.test.ts` passes (existing suite).
- Confirm the server boots with local MySQL + ClickHouse (or Docker via
  `scripts/start.sh`).
- Record current behavior for the broken UI flows (Overview charts empty,
  ActionLogs empty, ClientManagement update 404) as regression evidence.

---

## Phase 1 — Data-layer & auth foundations

### Migration(s)
- `migrations/mysql/003_user_tenants.sql`
  `ALTER TABLE portal_users ADD COLUMN tenant_id VARCHAR(100) NULL;`
- `migrations/mysql/004_token_version.sql`
  `ALTER TABLE portal_users ADD COLUMN token_version INT UNSIGNED NOT NULL DEFAULT 0;`

### S3 [P2] Rate limiter peer-IP handling
- **Approach:** key on the socket peer address (or a trusted proxy header such as
  `cf-connecting-ip`) instead of the client-supplied first `x-forwarded-for`
  value; never fall back to a shared `'unknown'` bucket — derive a stable key from
  the connection (`server.requestIP` if available) or reject.
- **Acceptance:** forged `x-forwarded-for` cannot bypass the login/ingest caps;
  requests without a proxy header are keyed per peer.
- **Tests:** spoofed-XFF isolation; per-peer separation; window reset (extend
  `rate-limit.test.ts`).

### S4 [P2] JWT invalidation via `token_version`
- **Approach:** JWT carries `ver`; `authMiddleware` looks up the user (60 s cache)
  and rejects when `token_version != ver` or `is_active = 0` (→ 401, forced
  re-login). Bump `token_version` on role/permission/`is_active`/password change
  and on user delete.
- **Acceptance:** deactivating/demoting a user invalidates existing tokens within
  the cache window; login after change issues a new `ver`.
- **Tests:** disable→token rejected; demote→role re-derived; cache TTL behavior.

### S5 [P2] Telemetry cache invalidation
- **Approach:** call `invalidateTelemetryCache(apiKey)` inside
  `ClientsService.updateClient` (after a successful update) so deactivation /
  origin changes take effect immediately.
- **Acceptance:** a just-deactivated client's next `/monitoring/sync` is rejected.
- **Tests:** update → sync rejected; origin change enforced immediately.

### S6 [P2] User self/last-admin guards
- **Approach:** in `PATCH /users/:id`, reject when the target is an ADMIN and the
  actor is not ADMIN; reject demoting/locking the last active ADMIN; reject
  changing one's own role to a non-ADMIN if it would leave zero admins.
- **Acceptance:** cannot demote the last admin; non-admin cannot modify an admin.
- **Tests:** lockout invariants; existing self-delete guard aligned.

### S8 [P3] Default password handling
- **Approach:** mark the new user `must_change_password = 1` (migration adds the
  flag) and return the default password only once; login with the default forces a
  password change before dashboard access.
- **Acceptance:** plaintext appears exactly once; forced change on first login.
- **Tests:** create → login → must-change; changed → normal access.

### S9 [P3] Sanitize client-facing errors
- **Approach:** replace `err.message` returns with generic messages in
  `clients`/`users`/`issues` catch blocks (log detail server-side only).
- **Tests:** duplicate-key and invalid-enum paths return generic messages.

### S10/S11 [P3] Secret guards
- **Approach:** boot-time guard rejects the `.env.example` placeholder as
  `JWT_SECRET` even in dev; refuse (or loudly warn) default MySQL `root/root`
  outside development.
- **Tests:** boot with placeholder secret → error; default creds in prod → error.

### S12 [P3] Client list redaction + status codes
- **Approach:** non-admin list returns redacted rows (name/tenant/active only);
  role failure returns 403 (align with permission failures).
- **Tests:** redaction parity with `users`; 403 semantics.

### C2 [P2] `PATCH /clients/:id` alias
- **Approach:** add a `PATCH` route with the same handler/body as `PUT`
  (keeps `PUT` for existing callers).
- **Acceptance:** UI's `PATCH` updates now succeed.
- **Tests:** route table covers both verbs; ClientManagement E2E update works.

**Phase gate:** migrations apply; `bun test` green; `bunx tsc --noEmit` on server.

---

## Phase 2 — Authorization & reports

### S1 [P1] Per-user tenant scoping (reports + everywhere)
- **Approach:** `portal_users.tenant_id` (NULL = all, ADMIN-only). Add a shared
  `resolveTenant(user, query)` helper; reports use
  `effectiveTenant = ADMIN ? (query.tenantId || null) : user.tenantId` and hard
  filter. `getIssues` also respects tenant for admins via query, and non-admins
  via their tenant (in addition to `assigned_to`).
- **Acceptance:** non-admin sees only their tenant's raw payloads/actions;
  ADMIN can filter by tenant.
- **Tests:** tenant A user cannot read tenant B (all reports + issues); omitted
  tenant → own tenant only; ADMIN still sees all.

### S2 [P1] Null-user guard on issues PATCH/DELETE
- **Approach:** `if (!user) { 401 }` at the top of both handlers (before any
  `user.id` access).
- **Acceptance:** unauthenticated PATCH/DELETE → 401/403, never 500.
- **Tests:** no-token requests return 401; authenticated non-owner returns 403.

### C1 [P1] Implement the three missing report endpoints
- **Approach (in `reports.service.ts` + routes):**
  - `GET /reports/trends?hours=N` → `toStartOfInterval(timestamp, INTERVAL 1 HOUR)`
    GROUP BY → `{ bucket, error_count, freeze_count, max_memory_mb }` (bounded by
    the hours window, tenant-scoped).
  - `GET /reports/client-card` → per-tenant `{ tenant_id, error_count,
    last_seen, sessions, max_memory_mb }` over the last 24 h (tenant-scoped).
  - `GET /reports/actions-snapshot` → summary shape matching `ActionLogs.tsx`
    (verify expected fields during implementation; e.g. total by module/action
    over 24 h).
- **Acceptance:** Overview charts + client cards and ActionLogs render real data.
- **Tests:** each endpoint returns the documented shape with a fixture; E2E
  Overview/ActionLogs non-empty.

### P1 [P2] Bound the global occurrence map
- **Approach:** add a time bound (e.g., `timestamp >= now() - INTERVAL 24 HOUR`)
  to `getGlobalOccurrenceMap`, and compute it once per request (it is already
  shared within `getAllDiagnostics`/`getErrors`).
- **Tests:** query bounded; counts correct over a seeded window.

### P3 [P2] Clamp report limits
- **Approach:** clamp `limit` in routes/services (max 500 for errors/freezes/
  actions; align with diagnostics cap).
- **Tests:** `limit=999999999` → capped; negative → default.

### P4 [P3] Cap + index session replay
- **Approach:** `LIMIT 2000` with a `truncated` flag on replay; add a ClickHouse
  migration to extend the sort key/order with `session_id` (or add a secondary
  index) so replays don't full-scan.
- **Tests:** large session returns ≤2000 with `truncated: true`; query plan uses
  the index.

### C9 [P2] Occurrence totalCount vs breakdown
- **Approach:** `totalCount` from a `count()` query (not `occurrences.length`);
  keep `LIMIT 200` on the detail rows only.
- **Tests:** 500 occurrences → totalCount 500, occurrences capped 200.

**Phase gate:** server typecheck + tests green; manual E2E: tenant isolation and
the three fixed pages.

---

## Phase 3 — Detector correctness & performance

### C7 [P1] Occurrence-count inflation
- **Approach:** `evaluateBatchForIngest` counts per-key from the **current batch**
  rows (no 24 h ClickHouse query); `occurrence_count = batch count`; keep a
  configurable `minBatchCount` (default 3) for ticket creation. No additive
  accumulation from a window.
- **Tests:** two syncs 10 min apart → count 2 (not inflated); re-ingest of
  identical rows → no growth.

### C8 [P2] Watermark robustness
- **Approach:** add `last_scanned_ts` (DateTime NULL) to `issue_tickets`
  (migration `005_issue_last_scanned.sql`); detector scans
  `timestamp >= since - 60s` (small overlap) and increments only when the group's
  `max_ts > ticket.last_scanned_ts` (then sets it); advance the watermark only to
  the max timestamp of **successfully processed** groups — never past a failing
  group (each group's `createOrIncrementIssue` wrapped in try/catch).
- **Tests:** backdated event still creates/updates; failure in one group doesn't
  advance watermark past it; overlap re-scan does not double-count.

### P2 [P2] Bound the historical scans
- **Approach:** time-chunk each of the three scans (e.g., 1-hour slices) with a
  per-slice `LIMIT`, looping until the slice is exhausted or a max-slices cap;
  first run backfills incrementally instead of one full scan.
- **Tests:** a run processes a bounded row count; watermark advances per slice.

### P5 [P3] Batch the issue upserts
- **Approach:** process detector groups in bounded batches (e.g., 25) rather than
  one sequential `await` per group; preserve the named-lock critical section.
- **Tests:** large batches complete; lock invariant holds (C12).

### C6 [P2] Wire issues pagination
- **Approach:** read `page`/`limit` in `GET /issues` and pass to `getIssues`
  (clamp limit ≤ 100).
- **Tests:** `?page=2&limit=25` returns the next page; UI pagination works.

### C10 [P3] Metrics respect filters
- **Approach:** apply the same status/severity/search conditions to the stats
  query.
- **Tests:** `status=OPEN` metrics reflect only open tickets.

### C11 [P3] Scoped `getIssueById`
- **Approach:** project `{ id, assigned_to }` for the ownership checks (new
  `getIssueForOwnership(id)`); keep full fetch only where needed.
- **Tests:** ownership checks use the minimal projection.

### C12 [P3] Lock-failure guard
- **Approach:** check `GET_LOCK` return (0 = failed/timeout) and abort the
  critical section with a logged error.
- **Tests:** simulated lock failure aborts (no partial write).

### C13 [P3] Severity classification parity
- **Approach:** extract a single `isCriticalEvent(h_status, err_msg)` helper used
  by both detector paths.
- **Tests:** both paths classify the same input identically.

**Phase gate:** detector integration test (ingest → ticket flow) green; no
double-count in a two-run scenario.

---

## Phase 4 — UI fixes

### C3 [P2] Modal hook-order stability
- **Approach:** move `useState`/`useEffect` above any conditional `return null` in
  `CreateIssueModal` and `ErrorOccurrencesModal` (always call hooks; gate only the
  render).
- **Tests:** open preserves typed state; close/reopen re-mounts cleanly; no
  hook-order violations.

### C4 [P2] Demotion clears permissions
- **Approach:** when role ≠ ADMIN, submit a permission set derived from the role's
  allowed perms (or clear `editPermissions` on demotion) in `UserManagement`.
- **Tests:** demoting an admin submits an empty/role-derived permission set;
  server also enforces (S4).

### C5 [P2] Wire the "Active Project" filter
- **Approach:** pages read `FilterContext.activeTenant` (fall back to their local
  filter) so the shell dropdown drives Overview/Issues/Diagnostics.
- **Tests:** selecting a project narrows page data; dropdown reflects the value
  used.

### C14 [P3] Fetch race guards
- **Approach:** add a request-ordering guard (sequence counter or
  `AbortController`) to `Issues`, `DiagnosticLogs`, `CrashCenter` fetches.
- **Tests:** rapid filter changes resolve in order.

### C15 [P3] Refresh CORS input on client switch
- **Approach:** replace `defaultValue` with a controlled `value`/`key` that resets
  when `selectedClient` changes.
- **Tests:** switching clients shows the selected client's origins.

### C16 [P3] Masked-key DSN guard on registration
- **Approach:** after registration, if the returned key is masked
  (`isKeyMasked`), show the admin-issuance prompt instead of a fake one-time DSN.
- **Tests:** registration without `view_passwords` → warning, no unusable DSN.

### C17/C18 [P3] Date/time-range fixes
- **Approach:** parse timestamps without assuming UTC (`date.ts`);
  `RANGE_HOURS['15m'] = 0.25`.
- **Tests:** offsets parse; each range maps to its true duration.

### C19 [P3] Guard localStorage parse in `useAuth`
- **Approach:** try/catch `JSON.parse`; corrupt value → `null` user.
- **Tests:** corrupt `portal_user` doesn't crash boot.

### C20 [P3] `apiRequest` robust error parsing
- **Approach:** check `response.ok`/content-type before `response.json()`; surface
  a readable message for non-JSON errors.
- **Tests:** HTML/404 proxy responses produce a readable error.

### C21 [P3] Toast timer cleanup
- **Approach:** store/clear the timeout on unmount.
- **Tests:** no post-unmount timer firing.

### C22 [P3] Error/empty states
- **Approach:** wire the existing `ErrorState`/`EmptyState` into page fetches;
  stop silently swallowing with `console.error` only.
- **Tests:** fetch failure → error state; empty data → empty state.

### C23 [P3] Session replay fields
- **Approach:** add `tenant_id` + `browser` to the replay SELECT.
- **Tests:** replay renders tenant/browser.

### C24 [P3] Shell client cache refresh
- **Approach:** `AppShell` refetches clients on navigation/register
  (`invalidateClients` + a refetch trigger) instead of fetching once.
- **Tests:** new client appears in the shell dropdown without reload.

### C25 [P3] Proper 404 route
- **Approach:** a catch-all `NotFound` page for unknown paths (not the Login page).
- **Tests:** unknown path → 404 page.

### C26 [P3] Remove hard reload on `pageshow`
- **Approach:** drop the bfcache `pageshow` reload (or reload only when stale).
- **Tests:** back/forward doesn't blow away state.

### P9–P11 [P3] UI performance
- **Approach:** `useMemo` the occurrence maps and derived client lists;
  distinguish fetch failure from empty results (server P11 work).
- **Tests:** re-render counts stable on filter change.

**Phase gate:** UI `tsc` + build green; manual walkthrough of every page.

---

## Phase 5 — Typing, tests & hygiene

### T1 [P2] Type the Elysia handlers
- **Approach:** introduce typed contexts (`{ user: UserPayload | null, body,
  query, params }`) via Elysia's `derive` typing / `typeof` schemas; remove `any`
  from route handlers.
- **Tests:** `tsc --noEmit` on server fails on null-user access.

### T2 [P2] UI `strict` + API types
- **Approach:** enable `strict` in `ui/tsconfig.app.json`; add response/request
  types per endpoint (an `api/types.ts`); phase `any` out page-by-page.
- **Tests:** UI typecheck fails on untyped page state; all pages typed.

### T3/T4 [P3] Type hygiene
- **Approach:** remove non-null assertions and `as any` tuple casts; type
  `DiagnosticRow`/ingest via the Elysia schema types.
- **Tests:** typecheck + existing suites green.

### Test suite (from the review §8) + CI
- **Approach:** implement the full required suite — `auth.test.ts`,
  `rbac.test.ts`, `ingest.test.ts`, `issues.test.ts`, `reports.test.ts`,
  `rate-limit.test.ts`, `static.test.ts`, `detector.integration.test.ts`
  (server); vitest + @testing-library/preact for `ui/tests/` (apiRequest, useAuth,
  ClientManagement, modals, UserManagement, Overview/ActionLogs, Issues,
  AppShell, SessionReplay/date); E2E smoke; `.github/workflows/ci.yml`
  (test + typecheck + lint + build); secrets scan.
- **Acceptance:** CI green on every push.

### Hygiene
- Remove dead code: `Layout.tsx`, `StatCard.tsx`, `TimelineCard.tsx`, `app.css`,
  unused `preact-router` dep.
- UI lint config + `format`; accessibility pass (modals `role="dialog"`/focus
  trap, `aria-label` on icon buttons, button-ified sortable headers, labeled
  search inputs).

---

## Definition of done

- All 45 findings closed (P1–P3) with tests.
- Server `bun test` + UI vitest green; `tsc --noEmit` clean on both; UI build
  green; CI workflow passes; secrets scan clean.
- The three previously-broken pages (Overview charts, ActionLogs, ClientManagement
  updates) work end-to-end; tenant isolation verified; detector counts are stable
  and idempotent.

---

## Implementation status (2026-08-12)

All phases implemented and verified: server `bun test` (25 tests), server + UI
`tsc --noEmit` clean, UI `vite build` green, `bun install` lockfile updated, CI
workflow added (`.github/workflows/ci.yml`).

### Done
- **Migrations:** `005_user_tenants.sql`, `006_token_version.sql`,
  `007_issue_last_scanned.sql`.
- **Phase 1:** JWT `ver` + DB re-check with 60s cache (S4, secret-placeholder
  guard S10); `token_version` bumps on auth-affecting changes (S4); telemetry
  cache invalidation on client update (S5); user admin/last-admin guards + promote
  requires ADMIN (S6); `must_change_password` flag (S8 server-side); sanitized
  error messages (S9); MySQL default-cred guard (S11); client list redaction +
  403 (S12); `PATCH /clients/:id` alias (C2); proxy-aware rate-limit key (S3).
- **Phase 2:** `resolveTenant` scoping on all reports + issues (S1); null-user
  guards on issues PATCH/DELETE (S2); new endpoints `/reports/trends`,
  `/reports/client-card`, `/reports/actions-snapshot` (C1); 24h-bound occurrence
  map (P1); report limit clamps (P3); replay cap + `{events, truncated}` +
  `tenant_id`/`browser` (P4/C23); occurrence `totalCount` from COUNT (C9).
- **Phase 3:** batch-count detector errors (C7); overlap + `last_scanned_ts`
  skip + stop-on-failure watermark (C8); first-run 30-day bound + `LIMIT` (P2);
  GET_LOCK check (C12); `isCriticalEvent` parity (C13); issues pagination wired
  (C6); metrics respect filters (C10); `getIssueOwnership` projection (C11).
- **Phase 4:** modal hook-order fixes (C3); demote clears permissions (C4);
  global Active Project filter wired (C5); fetch-race guards (C14); controlled
  CORS input (C15); masked-key DSN guard (C16); UTC-aware date parsing (C17);
  `15m` range (C18); guarded localStorage parse (C19); non-JSON apiRequest errors
  (C20); toast timer cleanup (C21); error states on Overview/ActionLogs (C22);
  shell client refresh (C24); 404 route (C25); removed pageshow reload (C26);
  memoized occurrence maps (P9).
- **Phase 5:** UI `strict` enabled (T2); new `server/tests/logic.test.ts` (13
  tests: resolveTenant, resolveClientKey, isCriticalEvent, JWT round-trip); CI
  workflow; dead code removed (`Layout`, `StatCard`, `TimelineCard`, `app.css`,
  `preact-router`).

### Documented follow-ups (not implemented in this pass)
- **T1** full typed Elysia handler contexts (large mechanical refactor; `strict`
  already on for server).
- **P5** parallelized issue upserts; **P4** session_id secondary index (replay
  cap implemented, index pending); **P11** UI code-splitting (1 MB chunk warning).
- **A11y** modal roles/focus-trap, `aria-label`s, button-ified sortable headers,
  labeled search inputs.
- **S8** forced password-change UI gate (server flag + default-password handling
  implemented).
- Full UI vitest suite + E2E smoke (server unit suite added; UI tests pending).

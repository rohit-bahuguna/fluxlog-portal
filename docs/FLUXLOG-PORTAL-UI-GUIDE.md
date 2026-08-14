# FluxLog Portal — UI Guide

This is the reference guide for the **FluxLog Portal UI** (`fluxlog-portal/ui`).
It documents the full frontend: the stack, project structure, authentication
flow, the API client layer, routing/shell, state management, every page and
component, the ClientManagement DSN/API-key handling, build & dev workflow, and —
in a dedicated chapter — how the UI interacts with the server over `/api/v1`.

Companion documents: `docs/FLUXLOG-PORTAL-SERVER-GUIDE.md` (the server side) and
`docs/FLUXLOG-PORTAL-CODE-REVIEW.md` (findings + required tests).

> **Recent changes (2026-08-12):** this guide reflects the fixes implemented per
> `docs/FLUXLOG-PORTAL-FIX-PLAN.md` — `strict` typing enabled, the global "Active
> Project" filter now drives pages, modal hook-order fixes, error states on
> Overview/ActionLogs, a proper 404 page, and dead code removed (`Layout`,
> `StatCard`, `TimelineCard`, `app.css`, `preact-router`).

---

## 1. Overview & tech stack

The UI is a single-page application served by the portal server. Despite the
project naming, it is built with **Preact 10** using a React-compatible surface
(`react` is aliased to `preact/compat`).

| Area | Technology |
|---|---|
| UI framework | Preact 10 (`preact`, `preact/compat`) |
| Build | Vite (`@preact/preset-vite`, Tailwind v4 via `@tailwindcss/vite`) |
| Styling | Tailwind CSS v4 + daisyUI |
| Routing | `wouter` |
| Charts | `apexcharts` (+ `lucide-preact` icons) |
| HTTP | Native `fetch` wrapper (`src/api/client.ts`) |

```ts
// tsconfig.app.json (excerpt) — React-compat aliasing
"compilerOptions": {
  "paths": { "react": ["./node_modules/preact/compat/"], "react-dom": ["./node_modules/preact/compat/"] }
}
```

The UI talks to the server exclusively over `/api/v1` (relative to the origin, or
`VITE_API_BASE` if set) using a JSON envelope and cookie authentication. There is
no separate auth token in JS-accessible storage — the JWT lives in an HttpOnly
cookie set by the server at login.

---

## 2. Project structure

```
ui/
├── index.html                # Vite entry HTML
├── vite.config.ts            # Preact + Tailwind plugins (no dev API proxy)
├── src/
│   ├── main.tsx              # bootstrap: mount App into #app
│   ├── app.tsx               # wouter routes, auth gate, pageshow reload
│   ├── index.css
│   ├── api/
│   │   ├── client.ts         # apiRequest() — fetch + envelope + 401 handling
│   │   └── clients.ts        # getClients() module-level memoized cache
│   ├── hooks/
│   │   ├── useAuth.ts        # user state, login/logout, hasPermission
│   │   ├── useToast.tsx      # toast context + hook
│   │   └── useDebouncedValue.ts
│   ├── context/
│   │   └── FilterContext.tsx # activeTenant + timeRange — now drives pages (C5)
│   ├── components/           # AppShell, ProtectedRoute, Modal, ChartCard,
│   │   │                     # MetricCard, StatusBadge, SearchInput,
│   │   │                     # TimeRangeSelector, CodeBlock, States,
│   │   │                     # ErrorOccurrencesModal, CreateIssueModal
│   ├── pages/                # Login, Overview, Issues, CrashCenter,
│   │   │                     # DiagnosticLogs, SessionReplay, ClientManagement,
│   │   │                     # UserManagement, ActionLogs
│   └── utils/date.ts         # date parsing/formatting helpers (UTC-aware, C17)
└── package.json
```

> Dead code removed in the fix pass: `Layout`, `StatCard`, `TimelineCard`,
> `app.css`, and the unused `preact-router` dependency.

---

## 3. Authentication flow

Authentication is **cookie-based**. The token never touches JavaScript.

1. **Login** — `useAuth().login(email, password)` POSTs `/auth/login`. The server
   sets the HttpOnly `portal_token` cookie; the UI stores the returned user
   profile in `localStorage['portal_user']` (for rendering role/permissions) —
   **not** the token.

```ts
// src/hooks/useAuth.ts (abridged)
const login = async (email: string, password: string) => {
  const res = await apiRequest<{ user: User }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
  localStorage.setItem('portal_user', JSON.stringify(res.user))
  setUser(res.user)
  return res.user
}
```

2. **Bootstrap** — on mount, `useAuth` calls `/auth/me` to validate the cookie and
   refresh the cached profile. On failure it clears the profile and shows the
   login page.

3. **Requests** — every call goes through `apiRequest`, which sends
   `credentials: 'include'` so the cookie is attached automatically.

```ts
// src/api/client.ts (full — post-fix)
const API_BASE = import.meta.env.VITE_API_BASE || '/api/v1'

export async function apiRequest<T = any>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  }
  const targetUrl = API_BASE.startsWith('http')
    ? `${API_BASE}${endpoint}`
    : `${window.location.origin}${API_BASE}${endpoint}`
  const response = await fetch(targetUrl, { ...options, headers, credentials: 'include' })

  if (response.status === 401) {
    localStorage.removeItem('portal_user')
    if (window.location.pathname !== '/login') window.location.assign('/login')
    throw new Error('Unauthorized')
  }

  // C20: never call response.json() on a non-JSON body (HTML proxy error, etc.).
  const contentType = response.headers.get('content-type') || ''
  const isJson = contentType.toLowerCase().includes('application/json')

  if (!response.ok) {
    if (isJson) {
      const json = await response.json().catch(() => null)
      throw new Error(json?.message || `API request failed (${response.status})`)
    }
    throw new Error(`API request failed (${response.status})`)
  }

  if (!isJson) return null as T

  const json = await response.json().catch(() => null)
  return json?.data !== undefined ? json.data : json
}
```

4. **Logout** — POSTs `/auth/logout` (clears the cookie server-side), clears the
   local profile, then hard-redirects to `/login`.

> **Robustness (C19/C20):** `useAuth` guards a corrupt `localStorage['portal_user']`
> (a bad JSON value yields a `null` user instead of crashing at boot), and
> `apiRequest` no longer throws a `SyntaxError` on non-JSON error responses.

---

## 4. API client layer

- **`src/api/client.ts`** — `apiRequest<T>(endpoint, options)`: envelope-aware
  fetch. Returns `json.data` when present, otherwise the full body. On 401 it
  clears the profile and redirects to `/login`.
- **`src/api/clients.ts`** — `getClients(force?)` returns a **module-level
  memoized promise** so every page (AppShell, Overview, Issues, modals) shares one
  `/clients` fetch. `invalidateClients()` drops the cache (used after
  registering a client).

```ts
// src/api/clients.ts (full)
let clientsPromise: Promise<any[]> | null = null
export function getClients(force: boolean = false): Promise<any[]> {
  if (!clientsPromise || force) {
    clientsPromise = apiRequest<any[]>('/clients').catch((err) => { clientsPromise = null; throw err })
  }
  return clientsPromise
}
export function invalidateClients() { clientsPromise = null }
```

---

## 5. Routing & app shell

`src/main.tsx` mounts `<App />`. `src/app.tsx` defines the `wouter` route table:

```tsx
// src/app.tsx (conceptual)
<Route path="/login" component={Login} />
<ProtectedRoute path="/" component={AppShell}>      // authed shell
  <Route path="/" component={Overview} />
  <Route path="/issues" component={Issues} />
  <Route path="/crash-center" component={CrashCenter} />
  <Route path="/diagnostics" component={DiagnosticLogs} />
  <Route path="/replay/:sessionId?" component={SessionReplay} />
  <Route path="/clients" component={ClientManagement} />
  <Route path="/users" component={UserManagement} />
  <Route path="/action-logs" component={ActionLogs} />
</ProtectedRoute>
```

- **`ProtectedRoute`** — redirects unauthenticated users to `/login`.
- **`AppShell`** — the dashboard frame: sidebar navigation, the active-project
  selector (reads/writes `FilterContext.activeTenant`), user menu + logout,
  and the routed page content. The client list refreshes on navigation (C24) so
  newly registered clients appear without a reload.
- **Unknown paths render a 404 page** (C25) instead of the login screen.
- The bfcache `pageshow` hard-reload was removed (C26).

---

## 6. State management & shared hooks

- **`useAuth`** — `{ user, loading, login, logout, hasPermission }`.
  `hasPermission` mirrors the server RBAC (ADMIN bypass except `view_passwords`).
- **`useToast`** (`src/hooks/useToast.tsx`) — toast context + `showToast`;
  auto-remove timers are tracked and cleared on unmount (C21).
- **`useDebouncedValue`** — debounce for search inputs.
- **`FilterContext`** (`src/context/FilterContext.tsx`) — holds `activeTenant` and
  `timeRange`. The **Active Project** selector now drives data on Overview,
  Issues, and DiagnosticLogs (C5); those pages bind their tenant filter to
  `useGlobalFilters()`.

---

## 7. Pages reference

Each page fetches from the server via `apiRequest` and renders tables/charts.
Data is typed loosely (`any[]`); the server response envelope is unwrapped by
`apiRequest`.

### 7.1 Login — `pages/Login.tsx`
Email/password form → `useAuth().login`. Shows a toast on error.

### 7.2 Overview — `pages/Overview.tsx`
Dashboard with stat cards, tenant table, and charts.
- `GET /reports/overview` → rows `{ tenant_id, error_count, freeze_count, max_memory_mb, last_sync }`.
- `GET /reports/trends?hours=N` → hour buckets `{ bucket, error_count, freeze_count, max_memory_mb }` for the three charts (C1 — implemented).
- `GET /reports/client-card` → per-tenant `{ tenant_id, error_count, last_seen, sessions, max_memory_mb }` (C1 — implemented).
- A `RANGE_HOURS` time selector drives the queries (`'15m'` = 0.25 h after C18).
- The global **Active Project** selector narrows the client table (C5); fetch failures show an error state (C22).

### 7.3 Issues — `pages/Issues.tsx`
Ticket list + metrics + create/edit/delete.
- `GET /issues?page=&limit=&tenantId=&status=&severity=&search=` → `{ tickets, metrics: { total, open, inProgress, resolved, criticalOpen }, totalPages }`.
- `POST /issues`, `PATCH /issues/:id`, `DELETE /issues/:id`.
- Pagination is **wired** (C6) — Next/Prev actually pages. The tenant filter is bound to the global Active Project selector (C5); a fetch-sequence guard prevents stale overwrites (C14).

### 7.4 CrashCenter — `pages/CrashCenter.tsx`
Error list + per-error occurrence modal.
- `GET /reports/errors` → rows (the UI fabricates defaults for `severity`/`status`/`env` when absent).
- `GET /reports/error-occurrences` → `{ totalCount, dailyBreakdown, occurrences }` (C9: `totalCount` is now a real count).
- The occurrence map is memoized (P9) and fetches are race-guarded (C14).

### 7.5 DiagnosticLogs — `pages/DiagnosticLogs.tsx`
Raw diagnostic timeline.
- `GET /reports/diagnostics?page=&limit=&tenantId=&eventType=` → `{ events, totalCount, totalPages }`.
- Fields used: `event_type, url, http_status, http_method, duration_ms, element, text, error_message, error_stack, memory_mb, dom_nodes, session_id, sync_trigger, active_components, raw_payload`.
- Tenant filter bound to the global Active Project selector (C5); race-guarded (C14).

### 7.6 SessionReplay — `pages/SessionReplay.tsx`
Per-session event timeline (reads `sessionId` from the URL query).
- `GET /reports/session/:sessionId` → `{ events, truncated }` (C23/P4); the page renders `data.events` and shows `tenant_id`/`browser` (no more "None"/"Unknown" fallbacks).
- Reads both `item.time`/`item.timestamp` and `item.memoryMB`/`memory_mb` etc.
  (dual-casing handled).

### 7.7 ClientManagement — `pages/ClientManagement.tsx`
Manage SDK clients, DSNs, origins, and copy SDK integration snippets (see §8).

### 7.8 UserManagement — `pages/UserManagement.tsx`
User CRUD.
- `GET /users` → full rows (with `role`/`permissions`) for `manage_users` holders,
  redacted `{ id, email }` for others.
- `POST /users`, `PATCH /users/:id`, `DELETE /users/:id` (self-delete blocked by
  the server).
- Demoting an ADMIN clears the admin permission set before submit (C4).

### 7.9 ActionLogs — `pages/ActionLogs.tsx`
Business audit log.
- `GET /reports/actions` → rows `{ timestamp, tenant_id, user_id, action, module, entity, entity_id, payload, ip_address }`.
- `GET /reports/actions-snapshot` → per-`(tenant, module, action)` `{ tenant_id, module, action, calls }` (C1 — implemented).
- Fetch failures show an error state with Retry (C22).

---

## 8. ClientManagement — DSN, API keys, and SDK snippets

The page that wires a new SDK client into the dashboard:

1. **Registration** — POST `/clients` with `{ name, tenantId, allowedOrigins }`.
   The server returns the client with a **one-time** `apiKey` (masked unless the
   actor holds `view_passwords`). If the key is masked, the UI shows an
   admin-issuance notice instead of an unusable DSN (C16); otherwise it shows a
   copyable DSN banner.
2. **Table** — clients list with masked keys (`flux_live_••••••••…`). `isKeyMasked`
   detects the masked form to decide whether to warn the user.
3. **DSN construction** — `${window.location.origin}/${tenantId}?key=${apiKey}`
   (password input with show/hide toggle + copy button).
4. **Allowed origins editing** — an input sent via `PATCH /clients/:id` (the
   server now exposes the PATCH alias — C2). The input is keyed by client id so it
   refreshes when switching clients (C15).
5. **SDK integration snippets** — `getIntegrationCode` produces Vanilla (CDN
   `<script>`), React, Angular and Vue snippets, each with the live DSN
   interpolated, shown in a select-all `<pre>` for copy.

```tsx
// src/pages/ClientManagement.tsx (abridged)
const dsn = `${window.location.origin}/${c.tenantId}?key=${c.apiKey}`
// copy via navigator.clipboard.writeText(dsn)
```

> The DSN contains the API key; it is intentionally copyable for onboarding. See
> the code review for the masked-key edge case.

---

## 9. Shared components

- **AppShell** — app frame (sidebar, project selector, header). `Layout.tsx` was
  removed as dead code in the fix pass.
- **ProtectedRoute** — auth gate.
- **Modal** — overlay dialog (a11y: `role="dialog"`/focus trap is a documented
  follow-up).
- **MetricCard** — dashboard stat primitive. (`StatCard`/`TimelineCard` were
  removed as dead code.)
- **StatusBadge** — colored status label; unknown → gray.
- **SearchInput** — text filter input (label-less — placeholder only).
- **TimeRangeSelector** — time-range dropdown.
- **ChartCard** — ApexCharts wrapper (create once, `updateOptions` on data change,
  destroyed on cleanup).
- **CodeBlock** — `<pre>` + copy button (uses `navigator.clipboard`).
- **States** — LoadingState / EmptyState / ErrorState (`ErrorState` is now used
  by Overview and ActionLogs — C22).
- **CreateIssueModal / ErrorOccurrencesModal** — form/modal overlays; hooks run
  unconditionally (render gated below) — hook-order stable (C3).
- **utils/date.ts** — UTC-aware parsing that respects offsets/Z suffixes (C17).

---

## 10. UI ⇄ Server interaction

The authoritative contract is `docs/FLUXLOG-PORTAL-SERVER-GUIDE.md §8`. Summary
from the UI side:

- **Base URL:** `VITE_API_BASE || '/api/v1'`, resolved against
  `window.location.origin` unless absolute. In dev, Vite has **no API proxy**, so
  you must set `VITE_API_BASE` (e.g., `http://localhost:4000/api/v1`) or requests
  404 against the Vite server.
- **Envelope:** `apiRequest` unwraps `{ status, message, data }` → returns `data`
  when present. Callers must know per-endpoint whether to expect `data` or the
  whole body (e.g., `{ status, message }`-only responses like logout).
- **Auth:** HttpOnly cookie (`credentials: 'include'`), `/auth/me` on boot, 401 →
  redirect to `/login`.
- **Resolved contract gaps (fix pass):** `/reports/trends`, `/reports/client-card`
  and `/reports/actions-snapshot` are now implemented (C1); `PATCH /clients/:id`
  is now registered on the server (C2); issues `page`/`limit` is wired (C6).
- **Remaining behavior note:** `GET /reports/overview?minutes=` is ignored by the
  server (overview is hardcoded to 24 h), and `GET /reports/errors` doesn't take a
  time range — the CrashCenter time selector is currently cosmetic.

---

## 11. Build & dev workflow

```bash
cd ui
bun install
bun dev                 # Vite dev server (default :5173)
bun run build           # build to ui/dist (served by the portal server)
```

- `vite.config.ts` uses `@preact/preset-vite` + `@tailwindcss/vite` only.
- The portal server serves the production build from `ui/dist` at the app origin
  (no separate static host needed in prod).
- Typecheck: `bunx tsc --noEmit -p tsconfig.app.json` — **`strict` is now enabled**
  (T2). The codebase still leans on explicit `any` (page state, event handlers);
  the code review's typing section records the phase-out plan.

---

## 12. Appendix

- **State typing:** pages are `any[]`-based; only `User` is a typed domain model.
  See the code review for the typing recommendations.
- **Accessibility:** modals lack `role="dialog"`/focus traps; icon-only buttons use
  `title` instead of `aria-label`; sortable headers aren't buttons.
- **Related docs:** `docs/FLUXLOG-PORTAL-CODE-REVIEW.md` (findings, required test
  suite, roadmap).

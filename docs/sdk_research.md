# FluxLog SDK — Final Development Research
**Status: Pre-development reference. Approved branding: FluxLog (@fluxlog)**

> Benchmarked against: Sentry, PostHog, Datadog, LogRocket.
> Every architectural decision here is backed by how real products at scale solve the same problem.

---

## Table of Contents
1. [Industry Benchmarks](#1-industry-benchmarks)
2. [Repository Strategy](#2-repository-strategy)
3. [SDK Internal Architecture](#3-sdk-internal-architecture)
4. [The DSN — Single Config Concept](#4-the-dsn--single-config-concept)
5. [Complete Configuration Reference](#5-complete-configuration-reference)
6. [Deployment Models](#6-deployment-models)
7. [Data Flow: End to End](#7-data-flow-end-to-end)
8. [What Already Exists (From Angular Code)](#8-what-already-exists-from-angular-code)
9. [Build Tooling & Toolchain](#9-build-tooling--toolchain)
10. [Versioning & Publishing](#10-versioning--publishing)
11. [Phased Build Roadmap](#11-phased-build-roadmap)
12. [Resolved Decisions](#12-resolved-decisions)

---

## 1. Industry Benchmarks

Before deciding anything, this is how real monitoring companies structure their products:

| Product | Server Repo | SDK Repo | npm Packages |
|---|---|---|---|
| **Sentry** | `getsentry/sentry` (private Django backend) | `getsentry/sentry-javascript` (**separate**) | `@sentry/browser` `@sentry/react` `@sentry/angular` |
| **PostHog** | `PostHog/posthog` (private Django backend) | `PostHog/posthog-js` (**separate**) | `posthog-js` `@posthog/react` `@posthog/core` |
| **Datadog** | Private | `DataDog/browser-sdk` (**separate**) | `@datadog/browser-rum` `@datadog/browser-logs` |
| **LogRocket** | Private | Private (**separate**) | `logrocket` `logrocket-react` |

### The universal pattern

**The backend server and the SDK always live in separate repositories.** This is not optional — it is the industry standard, for these concrete reasons:

| Reason | Explanation |
|---|---|
| **Independent release cycles** | Server may deploy 10× a day. SDK releases once a week. Coupling them blocks both. |
| **Different audiences** | Server repo is internal and private (has DB credentials, business logic). SDK repo can be public — clients can audit what they install. |
| **The SDK is its own product** | It has its own npm page, its own versioning, its own changelog, its own README. |
| **Connection is just HTTP** | SDK → server is one POST endpoint. No shared code. Only a shared data contract. |

---

## 2. Repository Strategy

### Two separate GitHub repositories

```
Your GitHub Account (or Organization)
│
├── monitoring-portal/            ← EXISTS TODAY (renamed from qbh-monitoring-portal)
│   ├── server/                   ← Bun/Elysia ingest + API
│   ├── ui/                       ← Preact dashboard
│   ├── migrations/
│   ├── docs/
│   │   ├── ui_architecture.md
│   │   └── sdk_research.md       ← This document
│   └── scripts/
│
└── fluxlog-sdk/                  ← NEW REPO (does not exist yet)
    ├── packages/                 ← Internal monorepo — multiple npm packages
    │   ├── core/                 ← @fluxlog/core
    │   ├── browser/              ← @fluxlog/browser
    │   ├── angular/              ← @fluxlog/angular
    │   ├── react/                ← @fluxlog/react
    │   └── vue/                  ← @fluxlog/vue
    ├── examples/                 ← Demo apps (not published)
    ├── docs/
    ├── .changeset/
    ├── pnpm-workspace.yaml
    └── package.json
```

### Why the SDK repo itself is a monorepo internally

The SDK repo has one git repository but exports multiple npm packages (one per framework).
This is exactly how Sentry (`sentry-javascript`) and PostHog (`posthog-js`) do it.
All framework packages share the `core` package as a dependency.
A React client installs `@fluxlog/react` — which automatically pulls in `@fluxlog/core`.
They never touch the Angular or Vue packages.

### The ONLY thing connecting both repos: the API contract

```
SDK (in client's browser)             monitoring-portal (your server)
        │                                       │
        │  POST /api/v1/monitoring/sync         │
        │  Headers:                             │
        │    x-api-key:  live_906ae8...         │
        │    x-project-id: acme-uae-prod        │
        │  Body: {                              │
        │    metadata: { ... },                 │
        │    timeline: [ ...events ]            │
        │  }                                    │
        │──────────────────────────────────────>│
        │  { status: "success", count: 87 }     │
        │<──────────────────────────────────────│
```

This JSON shape is documented as `PAYLOAD_SCHEMA.md` in **both** repos.
If the shape ever changes, the endpoint version is bumped (`/api/v2/...`) so old SDK
versions continue working against v1 while new ones use v2.

---

## 3. SDK Internal Architecture

### Full directory layout of `fluxlog-sdk/`

```
fluxlog-sdk/
│
├── packages/
│   │
│   ├── core/                               ← @fluxlog/core  (the engine)
│   │   ├── src/
│   │   │   ├── index.ts                    ← Public API exports
│   │   │   ├── sdk.ts                      ← MonitorSDK class: init(), destroy(), track(), setUser()
│   │   │   ├── config.ts                   ← Config parsing, DSN parser, validation, defaults
│   │   │   ├── store.ts                    ← IndexedDB queue (framework-agnostic)
│   │   │   ├── transport.ts                ← fetch-based chunked HTTP sender + retry
│   │   │   └── collectors/
│   │   │       ├── error.ts                ← window.onerror + unhandledrejection
│   │   │       ├── network.ts              ← fetch proxy + XMLHttpRequest wrapper
│   │   │       ├── navigation.ts           ← history.pushState + popstate listener
│   │   │       ├── click.ts                ← delegated DOM click listener
│   │   │       ├── performance.ts          ← requestAnimationFrame freeze detector
│   │   │       └── memory.ts              ← JS Heap sampling + DOM node count
│   │   ├── package.json                    ← { "name": "@fluxlog/core", "version": "1.0.0" }
│   │   ├── tsup.config.ts                  ← Build config: ESM + CJS + .d.ts
│   │   └── vitest.config.ts
│   │
│   ├── browser/                            ← @fluxlog/browser  (CDN/vanilla bundle)
│   │   ├── src/
│   │   │   └── index.ts                    ← Re-exports core + exposes window.MonitorSDK global
│   │   ├── package.json
│   │   └── rollup.config.ts                ← Produces monitor.min.js for CDN delivery
│   │
│   ├── angular/                            ← @fluxlog/angular
│   │   ├── src/
│   │   │   ├── monitor.module.ts           ← NgModule with static forRoot(config) method
│   │   │   └── error-handler.ts            ← Angular ErrorHandler → core SDK bridge
│   │   └── package.json                    ← peerDependencies: { "@angular/core": ">=14" }
│   │
│   ├── react/                              ← @fluxlog/react
│   │   ├── src/
│   │   │   ├── MonitorProvider.tsx         ← React Context Provider, calls MonitorSDK.init()
│   │   │   ├── ErrorBoundary.tsx           ← React Error Boundary → core SDK bridge
│   │   │   └── useMonitor.ts              ← Hook: returns { track, setUser, flush }
│   │   └── package.json                    ← peerDependencies: { "react": ">=17" }
│   │
│   └── vue/                               ← @fluxlog/vue
│       ├── src/
│       │   └── plugin.ts                   ← Vue Plugin: app.use(MonitorPlugin, config)
│       └── package.json                    ← peerDependencies: { "vue": ">=3" }
│
├── examples/                               ← Working demo apps. Not published to npm.
│   ├── react-vite/
│   ├── angular-17/
│   ├── vue-3/
│   └── vanilla-html/
│
├── .changeset/                             ← Auto-managed by Changesets tool
├── pnpm-workspace.yaml                     ← Lists all packages/*
└── package.json                            ← Root scripts + shared devDependencies
```

---

## 4. The DSN — Single Config Concept

### The problem it solves

Without DSN, a client must configure three separate values to point the SDK to the right server:

```typescript
// Three things to get right — easy to mix up between environments
MonitorSDK.init({
  apiKey: '...',      // from portal
  projectId: '...',   // from portal
  host: '...',        // what URL? depends on whether cloud or self-hosted
})
```

With DSN, all three are encoded in one string, generated by the portal. The client copies one value:

```typescript
MonitorSDK.init({
  dsn: 'https://live_906ae8...@fluxlog.app/acme-uae-prod'
})
```

### DSN format

```
https:// live_906ae8b828b97ad... @ fluxlog.app / acme-uae-prod
│         │                        │             │
Protocol  API Key                  Host          Project ID
```

### DSN variations across deployment models

| Context | DSN value |
|---|---|
| **FluxLog cloud (production)** | `https://live_906ae8...@fluxlog.app/acme-uae-prod` |
| **FluxLog cloud (staging)** | `https://live_906ae8...@fluxlog.app/acme-uae-staging` |
| **Local development** | `http://live_906ae8...@localhost:4000/localhost-test` |
| **Self-hosted server** | `https://live_yyy...@monitor.companyb.com/companyb-project` |

The SDK code doesn't change. It parses the DSN, extracts the host, and sends data there.

### The portal generates the DSN automatically

When a client creates a project in the FluxLog portal, the UI shows:

```
Your DSN:
https://live_906ae8b828b97ad122426114cbae923a@fluxlog.app/acme-uae-prod

[ Copy to clipboard ]

Quick setup:
npm install @fluxlog/react

MonitorSDK.init({ dsn: 'https://live_906ae8...@fluxlog.app/acme-uae-prod' })
```

### Fallback: explicit params (for clients who prefer it)

DSN is primary and recommended. For clients who prefer readable config:

```typescript
MonitorSDK.init({
  apiKey: process.env.MONITOR_API_KEY,
  projectId: process.env.MONITOR_PROJECT_ID,
  // host is optional — defaults to https://fluxlog.app if omitted
  host: process.env.MONITOR_HOST,
})
```

The SDK internally converts these three into a DSN representation. Both paths produce identical behavior.

---

## 5. Complete Configuration Reference

### 5.1 — Connection (Required — one of these two approaches)

**Option A — DSN (recommended, generated by portal):**

| Parameter | Type | Required | Description |
|---|---|---|---|
| `dsn` | `string` | **Yes** | Single string encoding API key + host + project ID. Generated and displayed by the portal. |

**Option B — Explicit params (alternative):**

| Parameter | Type | Required | Description |
|---|---|---|---|
| `apiKey` | `string` | **Yes** | The `live_...` API key from the portal |
| `projectId` | `string` | **Yes** | The project/tenant slug from the portal |
| `host` | `string` | No | Your server URL. Defaults to https://fluxlog.app. Required for self-hosted or local dev. |

---

### 5.2 — Context (Optional — all have defaults)

These add metadata to every event, making filtering in the dashboard much more useful:

| Parameter | Type | Default | Description |
|---|---|---|---|
| `environment` | `string` | `'production'` | Tags events with the deployment env. Common values: `'production'` `'staging'` `'development'` |
| `release` | `string` | `undefined` | App version or git commit SHA. e.g. `'v2.3.1'` or `'a3f91bc'`. Lets you filter errors by release. |
| `debug` | `boolean` | `false` | Prints SDK activity to the browser console. **Only enable in development.** |
| `enabled` | `boolean` | `true` | Master switch. If `false`, SDK runs in no-op mode — nothing is collected or sent. |

---

### 5.3 — Collector Toggles (Optional — all ON by default)

Every collector is enabled automatically. Clients opt OUT of specific ones they don't want.
If not specified in config, all six collectors run:

| Parameter | Type | Default | What It Captures |
|---|---|---|---|
| `collect.errors` | `boolean` | `true` | Uncaught JS exceptions + unhandled Promise rejections |
| `collect.network` | `boolean` | `true` | HTTP failures (4xx/5xx) + slow requests (configurable threshold) |
| `collect.navigation` | `boolean` | `true` | SPA route changes via History API |
| `collect.clicks` | `boolean` | `true` | Clicks on interactive elements (buttons, links, inputs) |
| `collect.performance` | `boolean` | `true` | UI freezes — main thread blocked beyond threshold |
| `collect.memory` | `boolean` | `true` | JS Heap size sampling + memory leak warnings |

---

### 5.4 — Advanced Tuning (Optional — for power users)

These let clients fine-tune the SDK's internal behaviour. Defaults are production-safe:

| Parameter | Type | Default | Description |
|---|---|---|---|
| `syncIntervalMs` | `number` | `14_400_000` *(4 hours)* | How often queued events are flushed to the server automatically |
| `maxQueueSize` | `number` | `500` | Queue size at which an immediate flush is triggered, regardless of timer |
| `chunkSize` | `number` | `100` | Number of events per HTTP request (events sent in batches to avoid large payloads) |
| `networkSlowThresholdMs` | `number` | `2000` | HTTP requests taking longer than this (ms) are logged as `network_slow` |
| `freezeThresholdMs` | `number` | `200` | Main thread blocks longer than this (ms) are logged as `ui_freeze` |
| `beforeSend` | `(event) => event \| null` | `undefined` | Interceptor called before each event is queued. Return `null` to drop the event silently. Use to strip PII or filter internal URLs. |

---

### 5.5 — User Identity Methods (Called programmatically, not in init config)

These are called as SDK methods, not config keys. Used to associate events with the logged-in user:

| Method | When to Call | Description |
|---|---|---|
| `MonitorSDK.setUser({ id, name?, email? })` | After successful login | Tags all subsequent events with user identity. Stored in memory (not persisted). |
| `MonitorSDK.clearUser()` | On logout | Stops tagging events with user info. |
| `MonitorSDK.track(eventName, properties?)` | Anytime | Log a custom business event. e.g. `track('invoice_created', { amount: 500 })` |
| `MonitorSDK.flush()` | Anytime | Manually triggers an immediate sync — useful before page unload or logout. |

---

### 5.6 — Full Config Example: What a Real Client Writes

```typescript
// .env.production
VITE_MONITOR_DSN=https://live_906ae8b828b97ad@fluxlog.app/acme-uae-prod
VITE_APP_VERSION=2.3.1

// .env.local (git-ignored — for local development)
VITE_MONITOR_DSN=http://live_906ae8b828b97ad@localhost:4000/localhost-test
VITE_APP_VERSION=local
```

```typescript
// main.tsx — React app entry point
import { MonitorSDK } from '@fluxlog/react'

MonitorSDK.init({
  // Required
  dsn: import.meta.env.VITE_MONITOR_DSN,

  // Recommended
  environment: import.meta.env.MODE,             // 'development' | 'production'
  release: import.meta.env.VITE_APP_VERSION,     // '2.3.1'
  debug: import.meta.env.DEV,                    // true only in dev builds

  // Optional: disable collectors they don't want
  collect: {
    clicks: false,        // this client opted out of click tracking
    // everything else defaults to true
  },

  // Optional: PII protection
  beforeSend: (event) => {
    if (event.url?.includes('/auth/')) return null  // never log auth URLs
    if (event.url?.includes('/payment/')) return null
    return event
  }
})

// After login — tag events with user
MonitorSDK.setUser({ id: user.id, name: user.name, email: user.email })

// On logout
MonitorSDK.clearUser()
```

---

## 6. Deployment Models

### Model 1: Cloud SaaS — Primary Model

You deploy the FluxLog portal to a cloud server at `fluxlog.app`.
Clients sign up, create a project, get a DSN, paste it in their `.env`.

```
[fluxlog.app]                       [Client's React/Angular/Vue App]
 Your cloud server                          │
        │                                   │
        │  ← POST /api/v1/monitoring/sync ──┤
        │    x-api-key: live_906ae8...      │
        │    x-project-id: acme-uae-prod    │
        │                                   │
  Validates key → writes to ClickHouse      │
  Client views dashboard on your portal     │
```

**SDK config:** DSN only — host is already embedded pointing to `fluxlog.app`.

**Build this first.** It is the primary revenue and user-facing model.

---

### Model 2: Open Source / Self-Hosted — Future Model

Any company can clone the FluxLog portal, deploy it on their own servers, and generate
their own API keys. The SDK's `host` field (or DSN host segment) points to their server instead of yours.

**SDK config:** Same DSN format — only the host portion differs.

**Decision**: The DSN design already supports self-hosted clients without any change to the SDK code. If you open source later, it just works.

---

### Model 3: Local Development — Not a Product Model

Every developer working on a client app needs to test the SDK before deploying.
They run the FluxLog portal locally on port 4000 and point the DSN to localhost.

```env
# .env.local
VITE_MONITOR_DSN=http://live_906ae8...@localhost:4000/localhost-test
```

This works right now with the existing monitoring portal setup.

---

## 7. Data Flow: End to End

```
Client Browser (any framework)
│
├── [error]       → error.ts collector       → window.onerror / unhandledrejection
├── [network]     → network.ts collector     → fetch() proxy + XHR wrapper
├── [navigation]  → navigation.ts collector  → history.pushState + popstate
├── [click]       → click.ts collector       → document addEventListener('click')
├── [freeze]      → performance.ts collector → requestAnimationFrame delta
└── [memory]      → memory.ts collector      → setInterval + performance.memory API
        │
        ▼  logEvent({ type, ...data, time })
  store.ts — IndexedDB "timeline" object store
  (survives page reload, offline periods, browser crashes)
        │
        ├── Immediate flush trigger:
        │   error / network_error / memory_leak_warning event logged
        │
        ├── Size flush trigger:
        │   Queue reaches maxQueueSize (default 500)
        │
        └── Interval flush trigger:
            Every syncIntervalMs (default 4 hours)
        │
        ▼  transport.ts
  Read ALL records from IndexedDB
  Split into chunks of chunkSize (default 100)
  For each chunk:
    POST [host]/api/v1/monitoring/sync
    Headers: { x-api-key, x-project-id }
    Body: { metadata: { userAgent, screen, startTime, trigger, ... },
            timeline: [ ...100 events ] }
    → On 200 success: DELETE those 100 records from IndexedDB
    → On failure: keep them, retry next flush
        │
        ▼
  FluxLog server (Bun / Elysia)
  ├── Validates x-api-key against clients table (MySQL)
  ├── Rejects with 401 if key invalid or inactive
  ├── Writes events to ClickHouse (monitoring_diagnostics database)
  └── Returns { status: "success", ingestedCount: 100 }
        │
        ▼
  Portal Dashboard (Preact UI)
  └── Timeline, error list, performance graphs, memory charts
```

---

## 8. What Already Exists (From Angular Code)

The existing Angular monitoring service in `qbh-erplite-ui` is the proof of concept.
When building `@fluxlog/core`, we are extracting this logic and removing Angular dependencies:

| Angular Code | → | SDK Core Equivalent | Change |
|---|---|---|---|
| `ClientDiagnosticsService` (class) | → | `MonitorSDK` (class in `sdk.ts`) | Remove `@Injectable`, `NgZone`, `Router` |
| `initDB()` | → | `store.ts` | No change — already pure IDB |
| `logEvent()` | → | `store.ts` | No change — already pure IDB |
| `syncInChunks()` | → | `transport.ts` | Replace `HttpClient` with `fetch()` |
| `removeChunkFromDB()` | → | `store.ts` | No change |
| `startRouterTracker()` | → | `navigation.ts` | Replace Angular Router with `history.pushState` proxy |
| `startClickTracker()` | → | `click.ts` | No change — already uses raw DOM |
| `startPerformanceTracker()` | → | `performance.ts` | No change — already uses `requestAnimationFrame` |
| `startMemoryTracker()` | → | `memory.ts` | No change — already uses `window.performance.memory` |
| `startComponentTracker()` | → | *(removed)* | Angular-specific (custom element tracking). Dropped. |
| `DiagnosticsInterceptor` | → | `network.ts` | Replace `HttpInterceptor` with `fetch()` + XHR proxy |
| `MonitoringModule` (NgModule) | → | `@fluxlog/angular` package | Becomes thin wrapper calling `MonitorSDK.init()` |
| `handleError()` (ErrorHandler) | → | `error.ts` | Replace Angular `ErrorHandler` with `window.onerror` |

---

## 9. Build Tooling & Toolchain

### Package manager: pnpm

pnpm is used for the SDK monorepo. Reasons:
- Faster than npm for monorepos (symlinks, not copies)
- `pnpm --filter @fluxlog/core build` — build only one package
- `pnpm -r build` — build all packages in dependency order
- Used by PostHog and majority of modern monorepos

### Build tool: tsup (for all packages except browser CDN bundle)

tsup is built on esbuild. Zero config. Used by thousands of open source packages.

```typescript
// packages/core/tsup.config.ts
import { defineConfig } from 'tsup'
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['cjs', 'esm'],   // CommonJS for Angular CLI, ESM for Vite/Webpack 5
  dts: true,                 // TypeScript .d.ts files for editor IntelliSense
  clean: true,               // wipe dist/ before each build
  sourcemap: true,           // readable stack traces in DevTools
  minify: true,              // smaller download for clients
  target: 'es2019',         // broadest browser support
})
```

### CDN bundle only: Rollup (for `@fluxlog/browser`)

tsup does not support UMD output (required for `<script>` tags). Only the `browser` package
uses Rollup to produce a single `monitor.min.js` file. All other packages use tsup.

### Build orchestration: plain pnpm workspaces

For v1, pnpm workspaces handle build ordering.

### Testing: Vitest

- Fast (same speed as esbuild)
- Zero config for TypeScript
- Compatible with jsdom for DOM-dependent collector tests

### Bundle size target: < 15KB gzipped for `@fluxlog/core`

This is a hard constraint. Any feature that pushes core above 15KB goes into a separate optional package.

---

## 10. Versioning & Publishing

### Semantic Versioning (SemVer)

Every package follows `MAJOR.MINOR.PATCH`:

| Bump | When |
|---|---|
| `PATCH` | Bug fix — no API change. e.g. Fixed memory leak in store.ts |
| `MINOR` | New feature — backward compatible. e.g. Added `MonitorSDK.track()` |
| `MAJOR` | Breaking change. e.g. Renamed `dsn` config key to `connectionString` |

### Tool: Changesets

Changesets is the standard tool for versioning in JavaScript monorepos.

```bash
# When you've made a change worth releasing:
pnpm changeset
# → Interactive prompt: which packages changed? patch / minor / major? describe the change.

# When ready to publish a release:
pnpm changeset version    # Reads all .changeset files, bumps versions, updates CHANGELOG.md
pnpm changeset publish    # Publishes changed packages to npm
```

**Key benefit:** You can release `@fluxlog/react@1.2.0` as a patch fix without bumping `@fluxlog/core`.
Or you can release all packages together for a major version.

### npm scope & publishing

All packages are published under the `@fluxlog` scope:

```
npm registry (public)
├── @fluxlog/core@1.0.0
├── @fluxlog/browser@1.0.0
├── @fluxlog/angular@1.0.0
├── @fluxlog/react@1.0.0
└── @fluxlog/vue@1.0.0
```

The FluxLog portal server is **never published to npm**. Only the `packages/*` directories are published.

---

## 11. Phased Build Roadmap

### Phase 0 — Setup (1 day) — Before any SDK code
- [ ] Create `fluxlog-sdk` as a new separate GitHub repository
- [ ] Initialize pnpm workspaces with `packages/` directory structure
- [ ] Install and configure Changesets
- [ ] Register npm organization scope `@fluxlog`
- [ ] Write `PAYLOAD_SCHEMA.md` in both repos — define the exact JSON the SDK sends and server receives

### Phase 1 — Core Package: `@fluxlog/core` (3-5 days)
- [ ] `config.ts` — DSN parser, config validation, defaults, TypeScript types
- [ ] `store.ts` — Decouple IndexedDB logic from Angular (use raw IDB API)
- [ ] `transport.ts` — Replace Angular HttpClient with native `fetch()` in chunked sync
- [ ] `collectors/error.ts` — `window.onerror` + `unhandledrejection`
- [ ] `collectors/network.ts` — `fetch()` proxy + XMLHttpRequest wrapper
- [ ] `collectors/navigation.ts` — `history.pushState` + `popstate`
- [ ] `collectors/click.ts` — Delegated click listener (direct port)
- [ ] `collectors/performance.ts` — `requestAnimationFrame` freeze check (direct port)
- [ ] `collectors/memory.ts` — Heap sampling (direct port)
- [ ] `sdk.ts` — `MonitorSDK.init()` wires all of the above together
- [ ] Unit tests with Vitest
- [ ] `tsup` build config → ESM + CJS + `.d.ts`
- [ ] Publish `@fluxlog/core@0.1.0` to npm

### Phase 2 — Browser / CDN Package: `@fluxlog/browser` (1 day)
- [ ] Re-export core
- [ ] Expose `window.MonitorSDK` global for script-tag usage
- [ ] Rollup build → `monitor.min.js` (target < 20KB gzipped)
- [ ] Publish `@fluxlog/browser@0.1.0`
- [ ] Upload to CDN (jsDelivr auto-picks up from npm, or self-host on R2/S3)

### Phase 3 — Framework Adapters (2-3 days)
- [ ] `@fluxlog/angular` — `MonitorModule.forRoot(config)` + Angular ErrorHandler bridge
- [ ] `@fluxlog/react` — `MonitorProvider` + `ErrorBoundary` + `useMonitor()` hook
- [ ] `@fluxlog/vue` — `MonitorPlugin` for `app.use(MonitorPlugin, config)`
- [ ] Working examples for each framework in `examples/`
- [ ] Publish all three adapter packages

### Phase 4 — Portal Integration (2 days)
- [ ] Server: validate `x-api-key` header against `clients` table in MySQL (currently accepted without validation)
- [ ] Server: return structured error `{ status: "unauthorized", message: "Invalid API key" }` on bad keys
- [ ] Portal UI: "Create Project" flow that generates and displays the DSN
- [ ] Portal UI: "Setup Instructions" tab with copy-paste code for each framework

### Phase 5 — Advanced (Later)
- [ ] `MonitorSDK.setUser({ id, name, email })` — event tagging (Phase 3 adds the method stub)
- [ ] `MonitorSDK.track(eventName, properties)` — custom business events
- [ ] `@fluxlog/cli` — source map upload tool for readable stack traces in the dashboard
- [ ] Web Vitals (LCP, FID, CLS) as an optional collector
- [ ] Session sampling: `sampleRate: 0.1` — only track 10% of sessions to reduce volume

---

## 12. Resolved Decisions

1. **Branding Name**: **FluxLog**
2. **npm Scope**: **`@fluxlog`**
3. **Repository Visibility**: **Open Source** (for SDK repository `fluxlog-sdk`)
4. **Bundle size hard limit**: **< 15KB gzipped** for `@fluxlog/core` (confirmed)
5. **Ingestion host fallback**: **`https://fluxlog.app`**

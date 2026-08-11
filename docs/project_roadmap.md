# FluxLog Portal & SDK: Project Roadmap & Refactoring Plan

> This document acts as the Master Coordinator for the FluxLog project, detailing the directory 
> reorganization map and the phased implementation steps to build the SDK and refactor the portal.

---

## 1. Directory Reorganization Map

To transition the codebase into a clean, modular structure ready for product delivery, we will reorganize the folder layout as follows:

```
fluxlog-portal/ (root directory)
├── server/                     ← Bun / Elysia server
│   ├── db/                     ← Database client exports (MySQL + ClickHouse)
│   ├── middleware/             ← Auth, CORS, & RBAC guards
│   ├── modules/
│   │   ├── auth/               ← Portal User sign-in/auth
│   │   ├── clients/            ← Client keys & DSN generation management
│   │   ├── ingest/             ← Log ingestion API (FluxLog SDK endpoint)
│   │   ├── issues/             ← Grouped issues & ticket management
│   │   ├── reports/            ← Query controllers for UI reports
│   │   └── users/              ← Internal portal access users list
│   └── index.ts                ← Main API server listener
│
├── ui/                         ← Preact / Vite dashboard UI
│   ├── src/
│   │   ├── api/                ← Fetch client modules
│   │   ├── components/         ← Reusable layout, card, modal elements
│   │   ├── pages/              ← Views (Overview, CrashCenter, SessionReplay, etc.)
│   │   └── app.tsx             ← Routing shell
│
├── migrations/                 ← Schema migrations
│   ├── mysql/                  ← Relational config migrations
│   └── clickhouse/             ← Analytics migrations
│
├── docs/                       ← Product specifications & guides
│   ├── ui_architecture.md
│   ├── sdk_research.md         ← Consolidated SDK Design
│   ├── sdk_security_research.md← Ingest authorization strategy
│   ├── sdk_advanced_topics.md  ← Eviction, Backoff, Symbolication
│   ├── orm_and_framework_research.md ← Database & Elysia choices
│   ├── ingestion_authorization_security.md ← Auth pipeline & plugin details
│   ├── ui_architectural_improvements.md ← UI Router, State, & Charts upgrade
│   └── project_roadmap.md      ← This document
│
└── package.json                ← Workspace controller (scripts, dependencies)
```

---

## 2. 3-Phase Refactoring & Build Roadmap

This coordinates the implementation steps across both the **FluxLog Portal** and the new **FluxLog SDK** repository.

### Phase 1: Security Hardening (Current Portal)
*   **Database (MySQL)**: 
    *   Add `is_active` and `allowed_origins` columns to the `portal_clients` table.
    *   Set up Drizzle ORM configuration and map existing MySQL tables.
*   **ClickHouse**:
    *   Scan all query functions in `reports.service.ts` and `issues.service.ts`.
    *   Refactor all concatenated queries to use parameterized `{name: Type}` placeholders to eliminate SQL injections.
*   **Elysia Server**:
    *   Build the `telemetrySecurity` plugin to validate headers (`x-api-key`, `x-project-id`) and CORS origins on ingestion.
    *   Integrate TypeBox schema validation on the `/api/v1/monitoring/sync` endpoint.
    *   Add `onError` global error sanitization hooks to the server listener.
    *   Transition JWT token delivery to secure HttpOnly cookies.

### Phase 2: Branding & Directory Reorganization
*   **Renaming**:
    *   Change root `package.json` package name to `"fluxlog-portal"`.
    *   Rename directories and replace any leftover references to `qbh` or `monitoring-portal` with `FluxLog` / `fluxlog-portal`.
*   **Restructuring**:
    *   Rearrange the files under `server/` and `ui/` to match the **Directory Reorganization Map** in Section 1.
*   **UI Lint Cleanups**:
    *   Clean up any remaining Tailwind arbitrary class warnings in `ui/`.

### Phase 3: SDK Integration UI & Setup Guides
*   **Client Management View**:
    *   Update the portal UI to construct and show the client's unique DSN string (e.g. `https://apiKey@domain/projectId`).
    *   Add an **Allowed Origins** text input field so clients can whitelist their browser domains.
*   **Setup Instructions view**:
    *   Add a tab showing copy-paste setup scripts for installing the `@fluxlog/react`, `@fluxlog/angular`, `@fluxlog/vue`, and `@fluxlog/browser` packages.

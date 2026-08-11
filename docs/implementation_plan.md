# FluxLog: Consolidated Master Implementation Plan

This document maps all 8 technical planning and research files into a step-by-step sequential development roadmap, ensuring that the development proceeds from foundational database setup to advanced SDK modules in the correct order.

---

## Step 1: Database & ORM Setup
*   **Source Document**: [orm_and_framework_research.md](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/docs/orm_and_framework_research.md)
*   **Purpose**: Establish a type-safe relational database schema mapping layer and perform initial security schema updates.
*   **Tasks**:
    *   Add `is_active` and `allowed_origins` columns to the MySQL `portal_clients` table using a migration script.
    *   Install `drizzle-orm` and `drizzle-kit` dev dependencies in the root project.
    *   Define the database schema using Drizzle's MySQL core mapping types.
    *   Configure the database connection pool using Drizzle’s MySQL client wrapper.

---

## Step 2: Server-Side Query Parameterization (ClickHouse Security)
*   **Source Document**: [orm_and_framework_research.md](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/docs/orm_and_framework_research.md)
*   **Purpose**: Remove SQL injection vulnerabilities from ClickHouse query strings.
*   **Tasks**:
    *   Locate all instances of `clickhouse.query` inside `reports.service.ts` and `issues.service.ts`.
    *   Refactor every string-concatenated or string-interpolated query (e.g. `WHERE tenant_id = '${tenantId}'`) to use parameterized query placeholders (`{tenantId: String}`) and supply the arguments securely via `query_params`.

---

## Step 3: Ingestion Authorization & Payload Validation
*   **Source Documents**: 
    *   [sdk_security_research.md](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/docs/sdk_security_research.md)
    *   [ingestion_authorization_security.md](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/docs/ingestion_authorization_security.md)
*   **Purpose**: Secure the log ingestion endpoint against unauthorized uploads, spam, origin spoofing, and invalid payload formats.
*   **Tasks**:
    *   Implement the Elysia request headers parser to extract `x-api-key` and `x-project-id` (supporting backward compatible `x-tenant-id`).
    *   Build a local in-memory key validation cache map with a 5-minute TTL to bypass database calls on repeat uploads.
    *   Enforce CORS Origin verification checks against the client's `allowed_origins` whitelist.
    *   Add TypeBox schema validation (`t.Object`) on the `/api/v1/monitoring/sync` endpoint body structure to automatically block malformed log uploads.

---

## Step 4: Server Exception Handling & Cookie Sessions
*   **Source Document**: [project_roadmap.md](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/docs/project_roadmap.md)
*   **Purpose**: Prevent server stack trace leaks and secure authentication credentials against Cross-Site Scripting (XSS).
*   **Tasks**:
    *   Register an `onError` exception hook in `server/index.ts` to log server-side errors privately and return a sanitized JSON error response to consumers.
    *   Refactor the login route to return JWT credentials inside a secure, `HttpOnly` Cookie (`set.cookie`).
    *   Update the `authMiddleware` verification hook to extract and decode the token from cookies.

---

## Step 5: Code Quality & Formatting Standards
*   **Source Document**: [development_experience_and_standards.md](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/docs/development_experience_and_standards.md)
*   **Purpose**: Establish unified formatting rules, code quality linters, and commit verification hooks for development.
*   **Tasks**:
    *   Create a root `.editorconfig` file to standardize indentation and line endings.
    *   Create a root `.prettierrc` configuration file to enforce code styling rules on save.
    *   Install ESLint and create the Flat Config `eslint.config.js` to run TypeScript check rules on `/server` and Preact JSX check rules on `/ui`.
    *   Set up Husky and lint-staged to run formatting and linting automatically before git commits.

---

## Step 6: Folder Reorganization & Project Renaming
*   **Source Document**: [project_roadmap.md](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/docs/project_roadmap.md)
*   **Purpose**: Clean up leftover brand names, rename package references, and clean files layout.
*   **Tasks**:
    *   Rename root `package.json` package to `"fluxlog-portal"`.
    *   Perform a global search-and-replace to rename occurrences of `qbh` or `monitoring-portal` to `FluxLog` / `fluxlog-portal`.
    *   Restructure the folders under `server/` and `ui/` to match the **Directory Reorganization Map**.

---

## Step 7: UI Routing, State, & Charts Upgrade
*   **Source Document**: [ui_architectural_improvements.md](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/docs/ui_architectural_improvements.md)
*   **Purpose**: Update routing, maintain filters across tabs, and enhance data visualizations in the dashboard.
*   **Tasks**:
    *   Migrate `preact-router` to `wouter` in `app.tsx`, configuring path parameters and protected routes.
    *   Update the API client (`ui/src/api/client.ts`) to resolve host URLs dynamically and support cookie authentication.
    *   Build a global Preact Context `FilterProvider` to preserve selected client filters and time ranges when switching dashboard tabs.
    *   Install a modern chart library (e.g. ApexCharts) to replace the static custom SVG lines with interactive hover-capable charts.

---

## Step 8: Dashboard Client Integration UI
*   **Source Documents**: 
    *   [sdk_research.md](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/docs/sdk_research.md)
    *   [project_roadmap.md](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/docs/project_roadmap.md)
*   **Purpose**: Provide an onboarding interface in the dashboard for clients to set up the SDK.
*   **Tasks**:
    *   Modify the **Client Management** view to automatically display the client's pre-filled DSN connection string.
    *   Add an **Allowed Origins** text input field so clients can register their browser domains.
    *   Create a tab page in the dashboard showing Copy-Paste Setup Instructions for React, Vue, Angular, and Vanilla JS.

---

## Step 9: SDK Monorepo Construction
*   **Source Documents**: 
    *   [sdk_research.md](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/docs/sdk_research.md)
    *   [sdk_advanced_topics.md](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/docs/sdk_advanced_topics.md)
    *   [project_roadmap.md](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/docs/project_roadmap.md)
*   **Purpose**: Build the universal `@fluxlog/*` JavaScript SDK packages and publish them.
*   **Tasks**:
    *   Initialize the `fluxlog-sdk` git repository with pnpm workspaces.
    *   Build `@fluxlog/core` containing the collectors, IndexedDB store (FIFO eviction + TTL), and exponential backoff retry transport.
    *   Build `@fluxlog/browser` configured with Rollup to output a browser-ready CDN script bundle.
    *   Build the framework adapters: `@fluxlog/react`, `@fluxlog/angular`, `@fluxlog/vue`.
    *   Configure Changesets for version control.

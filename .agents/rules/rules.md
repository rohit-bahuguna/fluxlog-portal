# FluxLog Development Rules & Agent Instructions

This document lists the coding rules, security guidelines, and architectural constraints that any AI agent or developer must adhere to while refactoring the **FluxLog Portal** or building the **FluxLog SDK**.

---

## 1. Naming & Branding Constraints

1.  **Product Name**: Use **FluxLog** as the product name.
2.  **SDK Package Scope**: All npm packages must be scoped under **`@fluxlog`** (e.g. `@fluxlog/core`, `@fluxlog/react`).
3.  **Portal Project Name**: The server and dashboard project is named **fluxlog-portal**.
4.  **No Legacy References**: Never introduce references to `qbh` or `qbs` in any new code, documentation, or configuration.

---

## 2. Database & Ingestion Security Rules

1.  **ClickHouse Query Security**:
    *   **NEVER** use string concatenation or template literals (`'${tenantId}'`) to inject user variables into ClickHouse queries.
    *   **ALWAYS** use parameterized queries with typed place-holders (e.g., `{tenantId: String}`) and supply arguments via the `query_params` property in `@clickhouse/client`.
2.  **MySQL Database Access**:
    *   **ALWAYS** use **Drizzle ORM** schemas and the query builder. Do not write raw MySQL query strings.
3.  **Ingestion Verification**:
    *   No telemetry data can be written to ClickHouse without verifying that the `x-api-key` and `x-project-id` exist and match in the MySQL database.
    *   This validation must pass through the **in-memory TTL cache** to avoid database bottlenecks.
4.  **JWT Session Storage**:
    *   **NEVER** store JWT session tokens in client-side `localStorage` or `sessionStorage` in production code.
    *   **ALWAYS** deliver tokens via secure **HttpOnly Cookies** managed by the server during login.

---

## 3. SDK Edge Case & Capacity Rules

1.  **Error Loop Protection**:
    *   The network request collector **must ignore** all outgoing requests destined for the FluxLog ingestion API.
    *   All collector handlers must wrap internal execution in a `try/catch` block. If an exception occurs, log it silently to the console using `console.warn` (only if `debug: true` is active) and **never** trigger a new error log event.
2.  **PII Privacy Masking**:
    *   The DOM click logger must never capture text from input elements of type `password`, payment inputs (`cc-*`), or any element containing the class `fluxlog-mask`, `data-fluxlog-mask`, or `data-private`. Masked elements must log text as `***`.
3.  **IndexedDB Capacity & Limits**:
    *   Enforce a hard limit of **`2000`** events inside the local IndexedDB timeline store.
    *   Use a **First-In, First-Out (FIFO)** eviction policy when the limit is exceeded.
    *   Prune local logs older than **`7 days`** on SDK startup.
4.  **Network Retry Backoff**:
    *   Sync request failures must use an exponential backoff strategy with random jitter:
        `t = Min(300, 5 * 2^attempt) + randomJitter`

---

## 4. UI Dashboard Rules

1.  **Routing**:
    *   Use **`wouter`** for SPA client-side routing. Do not use legacy `preact-router`.
2.  **API Host Resolution**:
    *   Do not hardcode host domains (like `localhost:4000`) in API client requests. Dynamically resolve paths using `window.location.origin` or Vite environment variables.
3.  **State Persistence**:
    *   Ensure the active project/tenant filter state is persisted globally using a Preact Context provider so selections are maintained when switching dashboard tabs.
4.  **Styling**:
    *   Keep CSS classes standard. Avoid custom arbitrary tailwind classes (like `w-[240px]`) in layouts where standard utilities (like `w-60`) can be used.

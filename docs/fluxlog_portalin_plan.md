# Implementation Plan: `fluxlog-portalin` Multi-Framework Test Harness

This document outlines the detailed roadmap for creating and executing the standalone **`fluxlog-portalin`** test harness running on **Port 4001** to verify the JS SDK's telemetry collectors, network proxies, IndexedDB buffers, and framework adapters.

---

## 1. Project Directory Structure

We will scaffold `fluxlog-portalin` as a sibling directory to `fluxlog-sdk` under `C:\Users\ADMIN\Desktop\QBH\fluxlog-portalin` using Bun workspaces:

```
fluxlog-portalin/
├── package.json               # Bun workspaces root configuration
├── server/
│   └── index.ts               # Bun static server (port 4001) + network simulation endpoints
├── public/
│   ├── index.html             # Multi-Framework Hub Dashboard Page
│   ├── sdk/
│   │   ├── monitor.global.js  # Synced SDK global IIFE script (copied via script)
│   │   └── test-kit.js        # Shared test controls, UI overlays, and event loggers
├── apps/
│   ├── vanilla/               # Vanilla HTML/JS test source
│   ├── react/                 # Vite + React error-boundary demo
│   ├── vue/                   # Vite + Vue error-handler demo
│   └── angular/               # Angular CLI 18 custom ErrorHandler demo
├── scripts/
│   ├── sync-sdk.ps1           # Copies built SDK bundle from fluxlog-sdk packages
│   └── build-all.ps1          # Vite/Angular builds to public/
```

---

## 2. Server Mock Endpoints (`server/index.ts`)

The Bun server on **Port 4001** will serve static assets from `public/` and provide specialized endpoints to mock real network situations:

*   `GET /delay?ms=3000` -> Mocks a slow network response (verifies the SDK's `network_slow` collector).
*   `GET /missing` -> Returns a 404 error (verifies the SDK's `network_error` collector).
*   `GET /mock-error-sync` -> Returns a 500 or 403 status code.
    *   *Purpose*: Verifies the SDK's transport exponential backoff retry logic.
    *   *Purpose*: Verifies **Error Loop Protection** (guarantees that ingestion sync requests failing on this endpoint do NOT trigger recursive `network_error` logs, which would crash the client with an infinite loop).

---

## 3. Shared Test UI (`public/sdk/test-kit.js` & `public/index.html`)

All example apps will import the same core control UI (`test-kit.js`) to guarantee consistent testing capabilities:

*   **Persistent Credentials**: Settings panel (Host, API Key, Project ID) stored in `localStorage` to easily target the running `fluxlog-portal` (Port 4000) or error sync mock.
*   **Standard Triggers**:
    *   Throw standard JS error (`window.onerror`)
    *   Trigger unhandled Promise rejection
    *   Log custom track event (`track()`)
    *   Set user identity (`setUser()` / `clearUser()`)
    *   Trigger PopState URL navigation changes
*   **Edge Case & Capacity Simulators**:
    *   **UI Freeze Simulator**: Blocks the main execution thread synchronously for 300ms+ using a `while` loop, verifying that the performance collector fires a `ui_freeze` event.
    *   **PII Masking Showcase**: Styled form elements including:
        *   `<input type="password">`
        *   `<input autocomplete="cc-number">`
        *   Elements with the class `.fluxlog-mask`, attribute `data-fluxlog-mask`, or `data-private`
        *   *Purpose*: Verifies that clicking/interacting with these elements masks the logged text as `***`.
    *   **Offline Simulator (Status 0)**: Attempts a `fetch` or `XHR` request to a refused port (e.g., `http://localhost:9999`) to confirm network error interception with status code `0`.
    *   **IndexedDB Storm Engine**: Rapidly records **2,100 logs** in a loop to verify:
        *   IndexedDB buffer persistence.
        *   The FIFO eviction policy (ensures the store caps at 2,000 events and prunes the oldest 100).
    *   **beforeSend Dynamic Hook**: Checkbox to toggle a custom filtering function (e.g. dropping navigation events before storage).

---

## 4. Multi-Framework Implementations

Each framework app under `apps/` will import `monitor.global.js` and implement framework-idiomatic error catching:

*   **Vanilla JS (`apps/vanilla/`)**: Uses standard script tags.
*   **React (`apps/react/`)**: Integrates `@fluxlog/react` adapters and wraps UI components with a standard React `<ErrorBoundary>` wrapper to capture react component render crashes.
*   **Vue (`apps/vue/`)**: Integrates `@fluxlog/vue` and registers handlers using `app.config.errorHandler` and component level `errorCaptured`.
*   **Angular (`apps/angular/`)**: Integrates `@fluxlog/angular` and registers a custom Angular `ErrorHandler` service provider to intercept Zone.js exceptions.

---

## 5. Automation Scripts

*   **`scripts/sync-sdk.ps1`**: A PowerShell utility to copy the built IIFE global bundle from `fluxlog-sdk/packages/browser/dist/monitor.global.js` to `fluxlog-portalin/public/sdk/monitor.global.js`.
*   **`scripts/build-all.ps1`**: Runs Vite builds for React and Vue, and the Angular CLI build for Angular, targeting their output directly into `public/<framework>/`.

---

## 6. End-to-End Verification Pipeline

1.  Start the FluxLog portal server on Port 4000.
2.  Start the Portalin harness server on Port 4001.
3.  Register a test client client "FluxLog SDK Test" / `fluxlog-sdk-test` in the portal dashboard.
4.  Navigate to `http://localhost:4001/react/` or other framework URLs.
5.  Trigger the various simulator events (Standard Errors, UI Freezes, PII inputs, IDB storms, Network failures).
6.  Verify that data successfully processes through the portal, populates ClickHouse, and renders on the dashboard charts/logs.

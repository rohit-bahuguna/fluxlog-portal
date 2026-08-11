# FluxLog Research: Edge Cases, PII Masking & Telemetry Symbolication

> This document details the technical strategy for handling critical runtime edge cases, user privacy controls, 
> storage limits, network retries, and production source map symbolication in the FluxLog SDK.

---

## 1. Loop Protection (Infinite Loop Prevention)

### The Risk
If the SDK itself contains an error, or if sending an error report fails due to a network issue, the browser might fire an error or network event. If the SDK intercepts this event and attempts to report it back to the FluxLog server, it will trigger another request, which could fail, causing an **infinite loop of error reporting**. This will crash the client app's tab, freeze the browser, and spam your server.

### The Mitigation Plan
1. **Filter Ingestion Domain Requests**: The network collector (`network.ts`) must check every outgoing request URL. If the target URL is the client's configured `ingestUrl` (derived from their DSN), **never log it**.
2. **Silent Collector Try/Catch**: All callback handlers inside the collectors (e.g., click tracker, performance tracker, error listeners) must be wrapped in `try/catch`. If a collector throws an error:
   * Do not call `logEvent()` with a type of `'error'`.
   * Log the error to the console using `console.warn` *only* if `debug: true` is set in configuration.
3. **Event Deduplication**: Track the last logged error signature (message + file + line). If the exact same error is generated multiple times within a 2-second window, discard the duplicates.

---

## 2. PII Masking & Privacy Rules

### The Risk
By default, capturing interactive click events gathers details like `element` selector and `target.innerText`. If a user clicks on an element displaying private data (e.g., a credit card input, an email address, or an account balance), the SDK could transmit Personally Identifiable Information (PII) to ClickHouse, violating GDPR/HIPAA compliance.

### The Mitigation Plan
1. **Input Fields**: Automatically block value extraction for password inputs (`type="password"`), payment inputs (`cc-*`), or input elements matching common sensitive classes or names.
2. **DOM Element Masking**:
   * If an element (or any of its parents) has the attribute `data-fluxlog-mask`, `data-private`, or a class `fluxlog-mask`, replace the `text` attribute of the logged click event with `***`.
3. **Global `beforeSend` Hook**: Provide a callback configuration where clients can sanitize or drop logs before they are queued:
   ```typescript
   beforeSend: (event) => {
     if (event.url.includes('/checkout/')) {
       // Strip query params or drop click elements
       event.element = undefined;
     }
     return event;
   }
   ```

---

## 3. IndexedDB Limits & Eviction Policy

### The Risk
If a user goes offline or if the ingestion server is unavailable for an extended period, the local queue in IndexedDB will grow indefinitely, consuming user storage and potentially triggering browser warnings.

### The Mitigation Plan
1. **Max Record Threshold**: Implement a hard limit of `2000` events in the IndexedDB queue (approximately 5-10MB).
2. **FIFO Eviction Policy**: Before adding a new event, check the record count. If the queue exceeds `2000` events, delete the oldest records (First-In, First-Out) before inserting the new event.
3. **TTL Cleanups**: During SDK startup, delete any events in IndexedDB that are older than `7 days`.

---

## 4. Ingestion Retry & Exponential Backoff

### The Risk
When the client attempts to sync events but the ingestion server responds with an error (e.g., HTTP 502/503/429 or network offline), retrying immediately can lead to a "thundering herd" problem, overloading the server and exacerbating the outage.

### The Mitigation Plan
Implement an **Exponential Backoff with Random Jitter** retry strategy:
1. When a chunk sync fails, wait `t` seconds before retrying.
2. The delay `t` is calculated as:
   `t = Min(maxDelay, base * 2 ^ attempt) + RandomJitter`
   * `base` = 5 seconds
   * `maxDelay` = 300 seconds (5 minutes)
   * `RandomJitter` = random number of seconds between 1 and 5
3. Keep events in IndexedDB during failures. Only attempt to flush again after the backoff delay.

---

## 5. Source Map Symbolication (Stack Trace Mapping)

### The Risk
Production JavaScript code is transpiled, bundled, and minified. When the SDK catches a runtime exception, the stack trace is obfuscated (e.g., `at Object.f [as onSubmit] (main-D93a.js:1:3485)`), which is useless for debugging.

### The Mitigation Plan

We will build a **Source Map De-obfuscation Pipeline** in Phase 5:

```
[ Developer CI/CD Build ]
   │
   ├── Generates main.js + main.js.map
   └── Uploads map to FluxLog Server via CLI
         POST /api/v1/source-maps/upload
         Headers: x-project-id, x-api-key

[ FluxLog Server (Storage) ]
   └── Stores .map files on local disk or S3/R2 Bucket
       grouped by project_id and release/version

[ Client App Crashes ]
   │
   ├── SDK captures minified stack trace (file: main.js, line: 1, col: 3485)
   └── Sends event to Ingestion API
         │
         ▼
[ Ingest Ingestion Service ]
   ├── Reads stack trace from ClickHouse payload
   ├── Fetches matching .map file for project_id + release
   ├── Decodes trace using 'source-map-js' library
   │     Original: src/components/checkout.ts: line 42
   └── Saves the de-obfuscated trace to MySQL/ClickHouse for UI display
```

### Action Items for v1:
* The SDK will capture and transmit the raw stack trace along with the `release` configuration version.
* The server will store the raw stack trace.
* The CLI tool (`@fluxlog/cli`) and the backend parsing logic will be built in Phase 5 to avoid blocking Phase 1 core delivery.

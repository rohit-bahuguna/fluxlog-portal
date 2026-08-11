# FluxLog Research: Ingestion API Security, CORS & Payload Contract

> This document details the secure validation of incoming telemetry data at the ingestion gateway
> without sacrificing performance under high logging loads.

---

## 1. The Security Problem in the Proof of Concept

Currently, the ingestion server accepts any payload and writes it directly to ClickHouse:
* It reads `x-api-key` or `x-tenant-id` from request headers.
* It passes them directly as the database `tenant_id` to ClickHouse.
* **Vulnerability:** Any malicious actor can flood your database with garbage data, pollute client dashboards, or guess active client keys to inject fake logs, because the keys are never checked against the MySQL client registry.

---

## 2. Secure Key Validation Pipeline

To make this a real-world SaaS and open-source product, the ingestion server must perform validation:

```
SDK POST request
   │
   ├── 1. Read x-api-key header (or extract from DSN)
   │      No key? → Rejects with 401 Unauthorized
   │
   ├── 2. Check Local In-Memory Cache
   │      Is key in memory cache and not expired?
   │        YES → Verify it matches project ID. Process payload.
   │
   ├── 3. Database Lookup (Cache Miss)
   │      Query portal_clients table in MySQL
   │        Not found? → Rejects with 401 Unauthorized
   │        Found?     → Store key-tenant pair in cache with 5m TTL
   │
   └── 4. Write to ClickHouse
          Use the secure, verified tenant_id resolved from the DB
```

---

## 3. High-Performance Caching Strategy

Database queries are too slow to run on every single ingestion request under heavy traffic.
Instead, we will use a **Local In-Memory TTL Cache** directly inside the Bun process:

```typescript
interface CachedClient {
  tenantId: string;
  expiresAt: number;
}

// Memory-efficient local key registry cache
const clientCache = new Map<string, CachedClient>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes TTL

export async function verifyIngestKey(apiKey: string, projectId: string): Promise<boolean> {
  const now = Date.now();
  let cached = clientCache.get(apiKey);

  if (cached && cached.expiresAt > now) {
    return cached.tenantId === projectId;
  }

  // Cache miss — Query MySQL database
  const [rows] = await pool.query(
    'SELECT tenant_id FROM portal_clients WHERE api_key = ?',
    [apiKey]
  );

  const client = (rows as any[])[0];
  if (!client) {
    return false; // key doesn't exist
  }

  // Store in cache
  clientCache.set(apiKey, {
    tenantId: client.tenant_id,
    expiresAt: now + CACHE_TTL_MS
  });

  return client.tenant_id === projectId;
}
```

### Why this cache model is perfect for both SaaS and Self-Hosted:
1. **Zero external dependencies:** Does not require Redis, keeping local deployment simple.
2. **Speed:** Memory Map lookups take `< 0.05ms`.
3. **Resilience:** If database goes down briefly, existing clients can still upload logs for 5 minutes.

---

## 4. CORS & Origin Validation

Because the SDK runs in public client browsers, it performs cross-origin HTTP requests (`CORS`) to your ingestion server.

### Default Mode: Permissive CORS
By default, the API route must respond with:
* `Access-Control-Allow-Origin: *`
* `Access-Control-Allow-Headers: x-api-key, x-project-id, Content-Type`
* This allows the SDK to upload logs from any client domain (e.g. `localhost`, `staging.client.com`, `production.client.com`).

### Advanced Mode: Domain Origin Whitelisting
To prevent other websites from copying a client's DSN and spamming their project:
* The client registers their allowed domains in the FluxLog portal (e.g., `['https://client.com', 'https://www.client.com']`).
* The portal stores this list in the database.
* During ingestion, the server checks the HTTP `Origin` header against the client's registered list.
* If the Origin is not whitelisted, the server rejects the upload with `403 Forbidden`.

*Note: We will support Permissive CORS by default in v1, and add Domain Whitelisting as an optional project setting in Phase 5.*

---

## 5. JSON Ingest Payload Contract

This is the exact JSON structure that the `@fluxlog` SDK will output, and the Elyisa server will validate.

```json
{
  "metadata": {
    "userAgent": "Mozilla/5.0 ... Chrome/120.0.0",
    "screen": "1920x1080",
    "startTime": "2026-08-10T12:00:00.000Z",
    "reportTime": "2026-08-10T12:05:00.000Z",
    "trigger": "size_limit",
    "connection": "4g"
  },
  "timeline": [
    {
      "time": "2026-08-10T12:01:15.120Z",
      "type": "click",
      "element": "button#submit-btn.btn-primary",
      "text": "Submit Payment"
    },
    {
      "time": "2026-08-10T12:02:00.340Z",
      "type": "network_slow",
      "url": "https://api.client.com/v1/checkout",
      "method": "POST",
      "durationMs": 2450
    },
    {
      "time": "2026-08-10T12:02:02.780Z",
      "type": "error",
      "error_type": "TypeError",
      "message": "Cannot read properties of undefined (reading 'status')",
      "error_stack": "TypeError: Cannot read properties of undefined...\n  at checkout.component.ts:45"
    }
  ]
}
```

---

## 6. Action items for "Start coding"

When we receive the "Start coding" trigger, we will implement this security check on the server side:

1. Create a middleware/plugin in Elysia (e.g. `auth.ts` or in `ingest.routes.ts`) to intercept `/api/v1/monitoring/sync` calls.
2. Read `x-api-key` and `x-project-id` from headers.
3. Validate them using the `verifyIngestKey` caching utility.
4. Only write to ClickHouse if validated; otherwise return `401`.

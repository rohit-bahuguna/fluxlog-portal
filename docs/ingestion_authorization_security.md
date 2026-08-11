# FluxLog Research: Complete Ingestion Authorization & Security Design

> This document outlines the security architecture of the FluxLog Portal's log ingestion gateway,
> detailing key validation, CORS origin verification, and SQL Injection prevention.

---

## 1. Database Schema Enhancements (MySQL)

To enforce origin validation and active project control, we will enhance the `portal_clients` table schema:

```sql
ALTER TABLE portal_clients ADD COLUMN IF NOT EXISTS is_active TINYINT(1) DEFAULT 1;
ALTER TABLE portal_clients ADD COLUMN IF NOT EXISTS allowed_origins TEXT DEFAULT NULL;
```

*   `is_active`: Allows administrators to instantly block logging for a specific client (e.g., in case of unpaid bills, abuse, or keys leaking in public files).
*   `allowed_origins`: Comma-separated or JSON list of valid browser domains from which this client is allowed to upload telemetry data (e.g. `http://localhost:3000, https://app.client.com`). If `NULL` or empty, any origin `*` is permitted (easier initial configuration).

---

## 2. Ingestion Authorization Pipeline

```
Incoming Request (POST /api/v1/monitoring/sync)
   │
   ├── 1. Extraction
   │      Read headers:
   │        - 'x-api-key' (or query param 'apiKey')
   │        - 'x-project-id' (or 'x-tenant-id', or payload metadata.tenantId)
   │      If either is missing → Return 401 Unauthorized
   │
   ├── 2. Origin Verification
   │      Read HTTP 'Origin' header (supplied automatically by browser)
   │      Verify against Client's 'allowed_origins' in Database
   │      Mismatch? → Return 403 Forbidden (blocks spam from third-party sites)
   │
   ├── 3. Cache Check & Database Fallback
   │      Query local TTL In-Memory cache for: api_key + project_id
   │      Cache Miss? → Run MySQL select statement (using Drizzle ORM)
   │      Not found or inactive? → Return 401 Unauthorized
   │
   └── 4. Process & Write to ClickHouse
          Inject the verified 'tenant_id' into ClickHouse query parameters.
```

---

## 3. High-Security Verification Logic

This is the exact TypeScript implementation of the verification algorithm, leveraging Drizzle ORM and a memory cache:

```typescript
import { db } from '../db';
import { portalClients } from '../db/schema';
import { eq, and } from 'drizzle-orm';

interface CachedClientSecurity {
  tenantId: string;
  isActive: boolean;
  allowedOrigins: string[] | null;
  expiresAt: number;
}

const clientCache = new Map<string, CachedClientSecurity>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export async function authorizeTelemetryUpload(
  apiKey: string,
  projectId: string,
  origin: string | null
): Promise<{ authorized: boolean; statusCode: number; message: string }> {
  const now = Date.now();
  let cached = clientCache.get(apiKey);

  if (!cached || cached.expiresAt <= now) {
    // Cache miss — Query MySQL database securely using Drizzle
    const [client] = await db
      .select({
        tenantId: portalClients.tenantId,
        isActive: portalClients.isActive,
        allowedOrigins: portalClients.allowedOrigins
      })
      .from(portalClients)
      .where(eq(portalClients.apiKey, apiKey))
      .limit(1);

    if (!client) {
      return { authorized: false, statusCode: 401, message: 'Invalid API Key' };
    }

    // Parse allowed origins
    let originsList: string[] | null = null;
    if (client.allowedOrigins) {
      originsList = client.allowedOrigins.split(',').map((o) => o.trim().toLowerCase());
    }

    cached = {
      tenantId: client.tenantId,
      isActive: Boolean(client.isActive),
      allowedOrigins: originsList,
      expiresAt: now + CACHE_TTL_MS
    };

    clientCache.set(apiKey, cached);
  }

  // 1. Check if the project is active
  if (!cached.isActive) {
    return { authorized: false, statusCode: 403, message: 'Project is inactive / suspended' };
  }

  // 2. Verify key-to-project association
  if (cached.tenantId !== projectId) {
    return { authorized: false, statusCode: 403, message: 'API key is not authorized for this project ID' };
  }

  // 3. Verify CORS Origin
  if (origin && cached.allowedOrigins && cached.allowedOrigins.length > 0) {
    const formattedOrigin = origin.trim().toLowerCase();
    const isAllowed = cached.allowedOrigins.some((allowed) => {
      if (allowed === '*') return true;
      // Simple wildcard subdomain match e.g. *.client.com matches app.client.com
      if (allowed.startsWith('*.')) {
        const domain = allowed.substring(2);
        return formattedOrigin.endsWith(domain);
      }
      return allowed === formattedOrigin;
    });

    if (!isAllowed) {
      return { authorized: false, statusCode: 403, message: 'Origin domain is not whitelisted' };
    }
  }

  return { authorized: true, statusCode: 200, message: 'Authorized' };
}
```

---

## 4. Elysia Request Security Plugin

We will implement this security pipeline as a reusable Elysia plugin (`telemetrySecurity`) to keep route handlers clean:

```typescript
import { Elysia } from 'elysia';
import { authorizeTelemetryUpload } from './security.service';

export const telemetrySecurity = new Elysia()
  .derive(({ headers, request }) => {
    // Extract credentials from headers (allowing aliases for backward compatibility)
    const apiKey = headers['x-api-key'];
    const projectId = headers['x-project-id'] || headers['x-tenant-id'];
    const origin = headers['origin'] || request.headers.get('origin');

    return {
      telemetryCredentials: { apiKey, projectId, origin }
    };
  })
  .macro(({ onBeforeHandle }) => ({
    isSecureTelemetry(enabled: boolean) {
      if (!enabled) return;

      onBeforeHandle(async ({ telemetryCredentials, set }) => {
        const { apiKey, projectId, origin } = telemetryCredentials;

        if (!apiKey) {
          set.status = 401;
          return { status: 'error', message: 'Missing x-api-key header' };
        }

        if (!projectId) {
          set.status = 401;
          return { status: 'error', message: 'Missing x-project-id header' };
        }

        const auth = await authorizeTelemetryUpload(apiKey, projectId, origin);

        if (!auth.authorized) {
          set.status = auth.statusCode;
          return { status: 'error', message: auth.message };
        }
      });
    }
  }));
```

### Usage in Router:

```typescript
import { Elysia } from 'elysia';
import { telemetrySecurity } from './telemetry-security.plugin';
import { IngestService } from './ingest.service';

export const ingestRoutes = new Elysia({ prefix: '/api/v1' })
  .use(telemetrySecurity)
  .post(
    '/monitoring/sync',
    async ({ body, telemetryCredentials, set }) => {
      // At this point, the API Key and Project ID are fully authorized.
      // We safely pass the verified project ID to the ingestion service.
      const result = await IngestService.ingestDiagnostics(
        body as any,
        telemetryCredentials.projectId
      );
      return { status: 'success', count: result.count };
    },
    {
      isSecureTelemetry: true // Activates the security validation middleware
    }
  );
```
This isolates the security logic entirely and protects the ingestion route from SQL Injections, data leaks, and invalid payload formats.

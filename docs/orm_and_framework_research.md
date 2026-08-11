# FluxLog Research: Database ORM & Backend Web Framework Selection

> This document establishes the database mapping layer (ORM) and validates the backend web framework 
> for the FluxLog Portal, ensuring high throughput, safety, and modern TypeScript integration.

---

## 1. Web Framework Decision: Keep Elysia

### The Decision: Yes, keep Elysia.
We should absolutely continue using **Elysia** as the core HTTP framework for the FluxLog Portal.

### Why Elysia is the Optimal Choice for Bun:

1. **Extreme Throughput Performance**:
   In runtime benchmarks, Elysia achieves **~70,000 requests per second** (req/s) when running on Bun.
   * *Elysia (Bun native)*: ~70k req/s
   * *Hono (Web standards native)*: ~60k req/s
   * *Fastify (Node adapted)*: ~18k req/s
   * *Express (Legacy Node)*: ~10k req/s
   
   Since FluxLog is an telemetry aggregator, the server must handle massive batches of logs coming in concurrently from many client browser instances. High throughput is a hard requirement.

2. **Bun-Native Optimization**:
   Elysia is engineered from the ground up for Bun's JavaScript engine and HTTP wrappers. It utilizes Bun’s native static route compiler, resulting in near-zero routing overhead.

3. **Type-Safe Validation Out of the Box**:
   Elysia includes built-in type validation via TypeBox (`t`), which compiles to fast validation functions. This enables safe payload validation for incoming SDK data at the route layer.

---

## 2. ORM Decision for Relational Data (MySQL)

### The Decision: Use Drizzle ORM with `mysql2` driver.
For the relational side (MySQL), which handles user accounts, client registry records, and issue tickets, we will replace the raw `mysql2` calls with **Drizzle ORM**.

### Why Drizzle ORM over Prisma?
* **Zero Overhead**: Drizzle acts as a thin wrapper over SQL. It compiles query builders directly to optimized SQL statements. There is no heavy runtime engine, keeping memory footprint minimal.
* **Bun Compatibility**: Drizzle has native integrations with Bun, working seamlessly with Bun's module resolution.
* **Type Safety**: Drizzle automatically infers TypeScript types directly from your database schemas, preventing runtime type mismatches.

### Implementation Blueprint for Drizzle ORM:

1. Define the schema in `server/db/schema.ts`:
   ```typescript
   import { mysqlTable, varchar, int, datetime, mysqlEnum, tinyint } from 'drizzle-orm/mysql-core';

   export const portalClients = mysqlTable('portal_clients', {
     id: int('id').autoincrement().primaryKey(),
     name: varchar('name', { length: 255 }).notNull(),
     tenantId: varchar('tenant_id', { length: 100 }).unique().notNull(),
     apiKey: varchar('api_key', { length: 255 }).unique().notNull(),
     createdAt: datetime('created_at').defaultExpression('CURRENT_TIMESTAMP')
   });
   ```

2. Query data safely:
   ```typescript
   import { drizzle } from 'drizzle-orm/mysql2';
   import mysql from 'mysql2/promise';
   import * as schema from './schema';

   const connection = await mysql.createConnection(process.env.MYSQL_URL);
   export const db = drizzle(connection, { schema });

   // Secure, type-safe query
   const clients = await db.select().from(schema.portalClients);
   ```

---

## 3. Database Strategy for Analytics Data (ClickHouse)

### The Decision: Keep `@clickhouse/client` (Do NOT use an ORM).
We will **not** attempt to map ClickHouse to a relational ORM. 

### Rationale:
1. **Analytics Engine Specifics**: ClickHouse is a columnar database designed for complex aggregates (`PARTITION BY`, `ORDER BY` indexes, specialized codecs). Relational ORMs do not support these features natively.
2. **SQL Parameterization**: Using the official `@clickhouse/client` is the industry standard. To eliminate SQL Injection vulnerabilities, we will strictly use **parameterized queries** instead of string concatenation.

### ClickHouse Parameterization Blueprint:
Instead of `WHERE tenant_id = '${tenantId}'`, queries will specify typed placeholders:

```typescript
const resultSet = await clickhouse.query({
  query: `
    SELECT timestamp, event_type, url, duration_ms, error_message
    FROM diagnostic_events
    WHERE tenant_id = {tenantId: String}
      AND event_type = {type: String}
    ORDER BY timestamp DESC
    LIMIT {limit: UInt32}
  `,
  query_params: {
    tenantId: tenantId,
    type: eventType,
    limit: 50
  },
  format: 'JSONEachRow'
});

const events = await resultSet.json();
```

---

## 4. Ingestion Payload Schema Validation (Elysia integration)

We will use Elysia’s TypeBox integration (`t`) to validate incoming payloads before they hit the database logic:

```typescript
import { Elysia, t } from 'elysia';
import { IngestService } from './ingest.service';

export const ingestRoutes = new Elysia({ prefix: '/api/v1' })
  .post(
    '/monitoring/sync',
    async ({ body, headers, set }) => {
      // route logic here...
    },
    {
      body: t.Object({
        metadata: t.Object({
          userAgent: t.Optional(t.String()),
          screen: t.Optional(t.String()),
          startTime: t.Optional(t.String()),
          reportTime: t.Optional(t.String()),
          trigger: t.Optional(t.String()),
          connection: t.Optional(t.String())
        }),
        timeline: t.Array(
          t.Object({
            time: t.String(),
            type: t.String(),
            url: t.Optional(t.String()),
            memory_mb: t.Optional(t.Number()),
            dom_nodes: t.Optional(t.Number()),
            duration_ms: t.Optional(t.Number()),
            element: t.Optional(t.String()),
            text: t.Optional(t.String()),
            error_message: t.Optional(t.String()),
            error_stack: t.Optional(t.String()),
            http_status: t.Optional(t.Number()),
            http_method: t.Optional(t.String())
          })
        )
      })
    }
  );
```
This guarantees invalid schemas are automatically rejected with a `400 Bad Request` before invoking any backend processing logic.

import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { initializeDatabases } from "./db/init";
import { ingestRoutes } from "./modules/ingest/ingest.routes";
import { authRoutes } from "./modules/auth/auth.routes";
import { usersRoutes } from "./modules/users/users.routes";
import { clientsRoutes } from "./modules/clients/clients.routes";
import { reportsRoutes } from "./modules/reports/reports.routes";
import { issuesRoutes } from "./modules/issues/issues.routes";
import { IssuesService } from "./modules/issues/issues.service";
import path from "path";

// Initialize Databases
const dbInit = initializeDatabases().catch((err) => {
  console.error("Database initialization error:", err);
});

const uiDist = path.join(process.cwd(), "ui", "dist");
const uiDistResolved = path.resolve(uiDist);
const isProduction = process.env.NODE_ENV === "production";

// Explicit CORS allowlist (never reflect arbitrary origins)
const corsOrigins = (process.env.PORTAL_CORS_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);
if (corsOrigins.length === 0) {
  corsOrigins.push("http://localhost:4000", "http://localhost:5173", "http://localhost:4001");
}

const app = new Elysia()
  .use(
    cors({
      origin: (request: Request) => {
        const origin = request.headers.get('origin')
        if (!origin) return true // same-origin / non-browser clients
        return corsOrigins.includes(origin)
      },
      credentials: true,
    })
  )
  // Global Exception Sanitizer
  .onError(({ code, error, set }) => {
    console.error(`[Server Error] Code: ${code} -`, error instanceof Error ? error.message : error)
    if (code === 'NOT_FOUND') {
      set.status = 404
      return { status: 'error', message: 'Not Found' }
    }
    set.status = code === 'VALIDATION' ? 400 : 500
    return {
      status: 'error',
      message: code === 'VALIDATION' ? 'Validation failed' : 'Internal Server Error',
    }
  })
  // Request Logging Middleware & Cache Control
  .onRequest(({ request, set }) => {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/')) {
      set.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, proxy-revalidate'
      set.headers['Pragma'] = 'no-cache'
      set.headers['Expires'] = '0'
    }

    if (!isProduction) {
      const timestamp = new Date().toLocaleTimeString()
      const method = request.method
      console.log(
        `[${timestamp}] 📡 HTTP ${method} -> ${url.pathname} (URL: ${request.url})`
      )
    }
  })
  .get("/health", () => ({ status: "ok", timestamp: new Date().toISOString() }))
  .use(ingestRoutes)
  .use(authRoutes)
  .use(usersRoutes)
  .use(clientsRoutes)
  .use(reportsRoutes)
  .use(issuesRoutes)
  // Static assets & SPA fallback routing
  .get("/*", async ({ path: reqPath, set }) => {
    // Never answer unknown API routes with the SPA shell
    if (reqPath === 'api' || reqPath.startsWith('api/')) {
      set.status = 404
      return { status: 'error', message: 'Not Found' }
    }

    const targetPath = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
    const filePath = path.resolve(uiDistResolved, targetPath);

    // Path traversal guard: only serve files physically inside ui/dist
    if (filePath !== uiDistResolved && !filePath.startsWith(uiDistResolved + path.sep)) {
      set.status = 404
      return { status: 'error', message: 'Not Found' }
    }

    const file = Bun.file(filePath);

    if (await file.exists()) {
      set.headers["Cache-Control"] = 'public, max-age=3600'
      return file;
    }

    // SPA Fallback for client-side routing
    const indexFile = Bun.file(path.join(uiDistResolved, "index.html"));
    if (await indexFile.exists()) {
      set.headers["Content-Type"] = "text/html";
      set.headers["Cache-Control"] = 'no-cache'
      set.headers["X-Content-Type-Options"] = 'nosniff'
      set.headers["X-Frame-Options"] = 'DENY'
      set.headers["Referrer-Policy"] = 'no-referrer'
      return indexFile;
    }

    return "Monitoring Portal API";
  });

app.listen(process.env.PORT || 4000);

// Automated issue detection runs off the request path: a periodic background job.
// (Previously syncHistoricalIssues ran on every GET /issues — full-table scans
// per page load + occurrence-count inflation.)
dbInit.then(() => {
  const DETECTOR_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
  setTimeout(() => {
    IssuesService.runDetectorIfDue().catch((err) =>
      console.warn('Scheduled issue detector error:', err?.message || err)
    )
  }, 30_000) // give migrations/connections time to settle
  setInterval(() => {
    IssuesService.runDetectorIfDue().catch((err) =>
      console.warn('Scheduled issue detector error:', err?.message || err)
    )
  }, DETECTOR_INTERVAL_MS)
})

console.log(
  `🚀 Monitoring Portal running at http://localhost:${app.server?.port} [ENV: ${process.env.NODE_ENV || "development"}]`,
);

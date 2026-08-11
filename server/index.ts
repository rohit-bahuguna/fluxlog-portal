import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { initializeDatabases } from "./db/init";
import { ingestRoutes } from "./modules/ingest/ingest.routes";
import { authRoutes } from "./modules/auth/auth.routes";
import { usersRoutes } from "./modules/users/users.routes";
import { clientsRoutes } from "./modules/clients/clients.routes";
import { reportsRoutes } from "./modules/reports/reports.routes";
import { issuesRoutes } from "./modules/issues/issues.routes";
import path from "path";

// Initialize Databases
initializeDatabases().catch((err) => {
  console.error("Database initialization error:", err);
});

const uiDist = path.join(process.cwd(), "ui", "dist");
const isProduction = process.env.NODE_ENV === "production";

const app = new Elysia()
  .use(cors())
  // Global Exception Sanitizer
  .onError(({ code, error, set }) => {
    console.error(`[Server Error] Code: ${code} -`, error instanceof Error ? error.message : error)
    set.status = code === 'VALIDATION' ? 400 : 500
    return {
      status: 'error',
      message: code === 'VALIDATION' ? 'Validation failed' : 'Internal Server Error',
    }
  })
  // Request Logging Middleware (Development Mode Only)
  .onRequest(({ request }) => {
    if (!isProduction) {
      const timestamp = new Date().toLocaleTimeString()
      const method = request.method
      const url = new URL(request.url)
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
    const targetPath = reqPath === "/" ? "index.html" : reqPath;
    const filePath = path.join(uiDist, targetPath);
    const file = Bun.file(filePath);

    if (await file.exists()) {
      return file;
    }

    // SPA Fallback for client-side routing
    const indexFile = Bun.file(path.join(uiDist, "index.html"));
    if (await indexFile.exists()) {
      set.headers["Content-Type"] = "text/html";
      return indexFile;
    }

    return "Monitoring Portal API";
  });

app.listen(process.env.PORT || 4000);

console.log(
  `🚀 Monitoring Portal running at http://localhost:${app.server?.port} [ENV: ${process.env.NODE_ENV || "development"}]`,
);

# Stage 1: Build Preact UI with Vite
FROM oven/bun:latest AS ui-builder
WORKDIR /app/ui
COPY ui/package.json ui/bun.lock* ./
RUN bun install
COPY ui/ ./
RUN bun run build

# Stage 2: Server Runner
FROM oven/bun:latest AS runner
WORKDIR /app

COPY package.json bun.lock* ./
RUN bun install --production

COPY server/ ./server
COPY migrations/ ./migrations
COPY scripts/ ./scripts
COPY --from=ui-builder /app/ui/dist ./ui/dist

RUN chmod +x /app/scripts/entrypoint.sh

EXPOSE 4000
ENV NODE_ENV=production
ENV PORT=4000

ENTRYPOINT ["/app/scripts/entrypoint.sh"]
CMD ["bun", "run", "server/index.ts"]
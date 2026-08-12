# Stage 1: Build Preact UI with Vite
FROM oven/bun:1.2.2-alpine AS ui-builder
WORKDIR /app/ui
COPY ui/package.json ui/bun.lock* ./
RUN bun install --frozen-lockfile
COPY ui/ ./
RUN bun run build

# Stage 2: Server Runner (non-root, pinned image)
FROM oven/bun:1.2.2-alpine AS runner
WORKDIR /app

RUN adduser -D -u 10001 fluxlog && chown -R fluxlog /app
USER fluxlog

COPY package.json bun.lock* ./
RUN bun install --production --frozen-lockfile

COPY server/ ./server
COPY migrations/ ./migrations
COPY scripts/ ./scripts

COPY --from=ui-builder --chown=fluxlog /app/ui/dist ./ui/dist

RUN chmod +x /app/scripts/entrypoint.sh

EXPOSE 4000
ENV NODE_ENV=production
ENV PORT=4000

ENTRYPOINT ["/app/scripts/entrypoint.sh"]
CMD ["bun", "run", "server/index.ts"]

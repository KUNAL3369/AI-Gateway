# =============================================================================
# AIGateway — Multi-stage Docker build
#
# Stage 1: install + compile
# Stage 2: minimal runtime with non-root user, dumb-init, HEALTHCHECK
#
# OCI Labels: https://github.com/opencontainers/image-spec/blob/main/annotations.md
# =============================================================================

# ---------------------------------------------------------------------------
# Stage 1 — Build
# ---------------------------------------------------------------------------
FROM node:22-alpine AS build

LABEL org.opencontainers.image.title="AIGateway" \
      org.opencontainers.image.description="Production AI Gateway — OpenAI-compatible API proxy with multi-provider routing" \
      org.opencontainers.image.vendor="AIGateway" \
      org.opencontainers.image.source="https://github.com/aigateway/aigateway" \
      org.opencontainers.image.licenses="MIT"

WORKDIR /app

# Copy dependency manifests first (cache-friendly layer)
COPY package.json package-lock.json ./
COPY apps/gateway/package.json apps/gateway/package.json
COPY libs/shared/package.json libs/shared/package.json
COPY libs/core/package.json libs/core/package.json
COPY libs/provider/package.json libs/provider/package.json

# Install ALL dependencies (dev deps needed for tsc build)
RUN npm ci

# Copy source files
COPY tsconfig.json tsconfig.base.json ./
COPY apps/gateway/ apps/gateway/
COPY libs/ libs/

# Build only the backend components — fail fast on compilation errors
RUN npx tsc -b apps/gateway libs/shared libs/core libs/provider

# Prune dev dependencies — only production deps in runtime
RUN npm prune --omit=dev

# ---------------------------------------------------------------------------
# Stage 2 — Runtime
# ---------------------------------------------------------------------------
FROM node:22-alpine

# dumb-init: proper signal forwarding (PID 1 reaps zombies, forwards signals)
RUN apk add --no-cache dumb-init

WORKDIR /app

# Create non-root user (uid 1001, gid 1001)
RUN addgroup -g 1001 app && \
    adduser -u 1001 -G app -s /bin/sh -D app

# Copy production artifacts from build stage
COPY --from=build /app/node_modules        node_modules/
COPY --from=build /app/package.json        ./
COPY --from=build /app/package-lock.json   ./

# Workspace package descriptors (needed for module resolution)
COPY --from=build /app/apps/gateway/package.json    apps/gateway/
COPY --from=build /app/libs/shared/package.json      libs/shared/
COPY --from=build /app/libs/core/package.json         libs/core/
COPY --from=build /app/libs/provider/package.json     libs/provider/

# Compiled output
COPY --from=build /app/apps/gateway/dist/            apps/gateway/dist/
COPY --from=build /app/libs/shared/dist/             libs/shared/dist/
COPY --from=build /app/libs/core/dist/               libs/core/dist/
COPY --from=build /app/libs/provider/dist/           libs/provider/dist/

# Runtime configuration
EXPOSE 8787

ENV NODE_ENV=production \
    AIGATEWAY_METRICS_ENABLED=true

USER app

# Healthcheck: liveness probe using /health/live (always 200)
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8787/health/live || exit 1

# dumb-init forwards SIGTERM/SIGINT to Node.js for graceful shutdown
ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "apps/gateway/dist/main.js", "start"]

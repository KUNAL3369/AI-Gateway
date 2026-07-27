# =============================================================================
# AIGateway Dashboard — Multi-stage build
#
# Build context: repo root (needed for tsconfig.base.json)
# Stage 1: Build Vite/React app
# Stage 2: Serve static files with nginx + proxy API to gateway
# =============================================================================

# ---------------------------------------------------------------------------
# Stage 1 — Build
# ---------------------------------------------------------------------------
FROM node:22-alpine AS build

WORKDIR /app

# Copy root tsconfig (dashboard extends ../../tsconfig.base.json)
COPY tsconfig.base.json ./

# Copy dashboard workspace
WORKDIR /app/apps/dashboard
COPY apps/dashboard/package.json package-lock.json* ./
RUN npm install

COPY apps/dashboard/ .
RUN npm run build

# ---------------------------------------------------------------------------
# Stage 2 — Runtime (nginx)
# ---------------------------------------------------------------------------
FROM nginx:alpine

# Remove default config
RUN rm /etc/nginx/conf.d/default.conf

# Copy custom nginx config
COPY apps/dashboard/nginx.conf /etc/nginx/conf.d/default.conf

# Copy built static files from build stage
COPY --from=build /app/apps/dashboard/dist /usr/share/nginx/html

# Create nginx cache directories and set ownership
RUN mkdir -p /var/cache/nginx/client_temp && \
    chown -R nginx:nginx /usr/share/nginx/html /etc/nginx /var/cache/nginx && \
    touch /var/run/nginx.pid && chown nginx:nginx /var/run/nginx.pid
USER nginx

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -qO- http://127.0.0.1:80/ || exit 1

CMD ["nginx", "-g", "daemon off;"]

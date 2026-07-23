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

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]

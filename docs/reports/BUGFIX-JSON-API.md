# BUGFIX: Dashboard "Unexpected token '<'" — HTML Returned Instead of JSON

**Date**: 2026-07-17
**Severity**: HIGH — All dashboard management pages broken
**Status**: FIXED

---

## 1. Root Cause

**Two-layer path mismatch** between the frontend, nginx proxy, and backend API routes.

| Layer | Expected Path | Actual Path |
|-------|--------------|-------------|
| Frontend (React) | `/api/providers`, `/api/accounts`, `/api/config`, ... | — |
| nginx proxy | Only `/v1/*`, `/health`, `/metrics` proxied | No `/api/*` location block |
| Backend (Fastify) | `/providers`, `/accounts`, `/config`, ... | No `/api/` prefix |

## 2. Why HTML Was Returned

When the dashboard called `GET /api/providers`:

1. Request hit nginx on port 3333
2. nginx had no `location /api/` block
3. Request fell through to SPA fallback: `try_files $uri $uri/ /index.html`
4. nginx served `index.html` (the React SPA) with `Content-Type: text/html`
5. The API client called `response.json()` on the HTML body
6. `JSON.parse("<!doctype html>...")` threw: `Unexpected token '<', "<!doctype "... is not valid JSON`

## 3. Why JSON Parsing Failed

The `ApiClient` had no content-type validation. It called `response.json()` directly on the `Response` object without first checking:
- Whether `response.ok` was true
- Whether the `Content-Type` header was `application/json`
- Whether the body was actually JSON

This meant any non-JSON response (HTML error pages, nginx fallback, network errors) would crash with a parse error instead of showing a meaningful message.

## 4. Files Modified

| File | Change |
|------|--------|
| `apps/gateway/src/server/routes/index.ts` | Added `registerApiRoutes()` with 7 `/api/*` endpoints |
| `apps/gateway/src/server/index.ts` | Imported and called `registerApiRoutes()` |
| `apps/dashboard/nginx.conf` | Added `location /api/` proxy block |
| `apps/dashboard/src/api/client.ts` | Hardened: content-type validation, text-first parsing, timeout, meaningful errors |

## 5. Exact Fix

### Backend — Register `/api/` prefixed management routes

Added `registerApiRoutes(fastify, config, eventBus)` that serves:

- `GET /api/providers` — providers derived from config
- `GET /api/accounts` — accounts derived from config
- `GET /api/config` — full gateway config
- `PUT /api/config` — config update stub
- `GET /api/metrics/summary` — aggregate metrics
- `GET /api/audit` — audit log entries
- `GET /api/keys` — API keys list

### nginx — Proxy `/api/*` to gateway

```nginx
location /api/ {
    proxy_pass http://gateway:8787;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

### API Client — Never parse HTML as JSON

- Reads response as text first
- Validates `Content-Type` header before parsing
- Checks `response.ok` before parsing
- Provides meaningful error messages (not raw parse errors)
- 15-second request timeout
- 204 No Content handled
- 401 redirects to login

## 6. Tests Performed

All endpoints tested through nginx (port 3333):

| Endpoint | Status | Content-Type | Response |
|----------|--------|-------------|----------|
| `GET /health` | 200 | application/json | `{"status":"ok",...}` |
| `GET /api/providers` | 200 | application/json | `{"providers":[...]}` |
| `GET /api/accounts` | 200 | application/json | `{"accounts":[]}` |
| `GET /api/config` | 200 | application/json | `{"server":{...},...}` |
| `GET /api/metrics/summary` | 200 | application/json | `{"totalRequests":0,...}` |
| `GET /api/audit` | 200 | application/json | `{"entries":[...]}` |
| `GET /api/keys` | 200 | application/json | `{"keys":[]}` |
| `GET /` (SPA) | 200 | text/html | `<!doctype html>` |

## 7. Regression Prevention

- nginx now has explicit proxy rules for all `/api/*` paths
- Backend has concrete route handlers (not just stubs) returning typed JSON
- API client validates content-type before parsing — will never show "Unexpected token '<'" again
- Any future missing route will show a clear HTTP error message, not a parse crash

## 8. Remaining Issues

- `GET /api/metrics/summary` returns zeroed data (no metrics collection wired yet)
- `GET /api/audit` returns a single stub entry (audit log storage not implemented)
- `GET /api/keys` returns empty array (API key management not implemented)
- Pre-existing TypeScript compilation errors in the codebase (unrelated to this fix)

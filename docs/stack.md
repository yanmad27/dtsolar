# Stack decision record

Status: accepted. **Official stack set by the product owner**, replacing the earlier hackathon choice (Vite + Fastify + in-memory, a former shared domain package). Binding API contract: `docs/api-contract.md`.

| Area | Choice |
|---|---|
| Monorepo | npm workspaces: `apps/api`, `apps/web`, `packages/shared` (`@dt/shared`, compiled to `dist`) |
| Web | Next.js 15 (App Router) / React 19, port 3000; TanStack Query, Tailwind, Recharts, lucide-react |
| API | NestJS 11 + TypeORM 0.3 (mysql2), port 3001, prefix `/api/v1` |
| Database | MySQL 8 (InnoDB, utf8mb4, UTC); `synchronize:false`, migrations only, idempotent seeds |
| Queue / cache | Redis 7 + BullMQ; separate worker process (`src/worker.ts`) |
| Realtime | WebSocket via socket.io |
| Files | Local storage outside the source tree; `files` metadata table; path `storage/organizations/{orgId}/{module}/{yyyy}/{mm}/{uuid}.ext`; download only via `GET /api/v1/files/:id/download` (JWT + permission + org check) |
| Auth | JWT access token (in-memory on web) + httpOnly refresh cookie with rotation; RBAC; multi-tenant (`organizationId` from JWT only) |
| Process / edge | PM2 (`dt-energy-web`, `dt-energy-api` cluster, `dt-energy-worker` single fork) + Nginx |
| AI | Stub behind `RootCauseAnalyzer` in Nest now; Python service later |

History: Vite + Fastify + in-memory seed (hackathon prototype) was superseded by the product owner's stack above.

## Conventions
Tables snake_case, entities PascalCase, props camelCase; PK BIGINT UNSIGNED AUTO_INCREMENT (strings in DTOs); `TenantEntity` base for business tables; tenant indexes start with `organization_id`; telemetry indexes `(device_id, recorded_at)`, `(site_id, recorded_at)`, `(organization_id, recorded_at)`.

## Deploy
- Run migrations **once per release before `pm2 reload`** (`npm run migration:run` in `apps/api`); never on cluster start (concurrent instances race).
- Behind Nginx set `TRUST_PROXY=1` (or `loopback`) so the auth throttle keys on the real client IP; never `true` on an exposed API.
- Install `deploy/nginx/dt-energy-proxy-headers.conf` into `/etc/nginx/snippets/`; site config in `deploy/nginx/dt-energy.conf` (`/` → :3000, `/api/` → :3001, `/socket.io/` upgrade). `nginx -t` has not been run.
- socket.io (`/realtime`, `apps/api/src/realtime`) under PM2 cluster mode: **TODO** before running >1 API instance — either Nginx/PM2 sticky sessions, or websocket-only transport plus `@socket.io/redis-adapter` (needed so `emitToOrg` from one instance, or from the worker, reaches clients on another). Single instance works as is.
- Env file lives outside the repo (`DT_ENV_FILE`, default `/etc/dt-energy/.env`). Backups: `docs/backup.md`.

## Consequences
- Infra required for dev and tests: `npm run db:up` (MySQL + Redis).
- The in-memory demo module (`apps/api/src/demo`) is transitional until customers/sites/alerts/tickets move into MySQL.

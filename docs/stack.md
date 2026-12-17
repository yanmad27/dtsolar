# Stack decision record

Status: accepted (database moving to PostgreSQL + TimescaleDB: see ADR below). **Official stack set by the product owner**, replacing the earlier hackathon choice (Vite + Fastify + in-memory, a former shared domain package). Binding API contract: `docs/api-contract.md`.

| Area | Choice |
|---|---|
| Monorepo | npm workspaces: `apps/api`, `apps/web`, `packages/shared` (`@dt/shared`, compiled to `dist`) |
| Web | Next.js 15 (App Router) / React 19, port 3000; TanStack Query, Tailwind, Recharts, lucide-react |
| API | NestJS 11 + TypeORM 0.3 (pg), port 3001, prefix `/api/v1` |
| Database | PostgreSQL 17 + TimescaleDB (timestamptz, session UTC); `synchronize:false`, migrations only, idempotent seeds |
| Queue / cache | Redis 7 + BullMQ; separate worker process (`src/worker.ts`) |
| Realtime | WebSocket via socket.io |
| Files | Local storage outside the source tree; `files` metadata table; path `storage/organizations/{orgId}/{module}/{yyyy}/{mm}/{uuid}.ext`; download only via `GET /api/v1/files/:id/download` (JWT + permission + org check) |
| Auth | JWT access token (in-memory on web) + httpOnly refresh cookie with rotation; RBAC; multi-tenant (`organizationId` from JWT only) |
| Process / edge | Production: Dokploy (Docker Compose, `docker-compose.dokploy.yml`, see `docs/deploy.md`). Alternative self-hosted path: PM2 (`dt-energy-web`, `dt-energy-api` cluster, `dt-energy-worker` single fork) + host Nginx |
| AI | Stub behind `RootCauseAnalyzer` in Nest now; Python service later |

History: Vite + Fastify + in-memory seed (hackathon prototype) was superseded by the product owner's stack above.

## ADR: PostgreSQL + TimescaleDB replaces MySQL 8 (#304)

Status: **accepted, in progress on `issue-304-postgres`**. Tracking issue: #304. The table above still describes `main` until the final PR lands (CLAUDE.md and the table are updated in the docs sub-PR 9, not here).

**Decision.** PostgreSQL + TimescaleDB becomes the single database for business data and telemetry (one instance). TypeORM stays; DTO IDs stay decimal strings. No Kafka/ClickHouse/microservices.

**Rollout: Option B (D2).** Long-lived integration branch `issue-304-postgres` cut from `main`; ~10 small sub-PRs (`Refs #304`, base = the integration branch, CI green on PG only); one final PR to `main` (`Closes #304`). No dual-driver code, no `DB_TYPE`, no per-dialect SQL. `main` keeps the demo flow working and stays on MySQL until the final merge; a narrow soft feature freeze applies (entities, migrations, raw SQL, seeds, CI/compose/env, MySQL-specific tests), tracked in `docs/STATUS.md` and the label `blocked:pg-freeze`.

**Decisions D1–D13**
- **D1** MySQL is dropped after cutover (no second supported database; `mysql2` removed).
- **D2** Option B: integration branch + sub-PRs + single cutover (above).
- **D3** Search and uniqueness stay accent- and case-insensitive ("ha noi" finds "Hà Nội"): `unaccent` + ICU collation (not `citext`).
- **D4** Pinned `timescale/timescaledb:<2.x>-pg17` (ICU support verified in sub-PR 2; Debian HA image as fallback); Timescale community features, free to self-host inside our SaaS.
- **D5** Telemetry scope: `telemetry_samples` and `vendor_readings` stay separate; existing daily tables remain the day/month/year source; typed vendor columns and continuous aggregates are post-merge follow-ups.
- **D6** One new PG baseline migration replaces all existing MySQL migrations (32 on main at the freeze; history stays in git); `migration:generate` must yield no diff.
- **D7** Simulated telemetry is regenerated on PG, not copied.
- **D8** Production topology (managed vs self-hosted, WAL/PITR) deferred.
- **D9** CLAUDE.md edits limited to lines the stack change makes false (sub-PR 9).
- **D10** Demo-clock-safe retention: no wall-clock compression/retention policy in the baseline; retention is the per-org `Clock` job `telemetry.purge-raw` (#41): opt-in (`TELEMETRY_RETENTION_MODE`, default `dry-run`), frozen-clock orgs skipped.
- **D11** Production treated as demo data + fresh PG baseline and seed, subject to D13.
- **D12** Production stays on MySQL until a human-approved cutover (production auto-deploys `main`); `docker-compose.dokploy.yml` changes only in the final sub-PR.
- **D13** Production cutover (answered by the product owner on #304): the real SolaX connection (site 477), any real tenants and uploads are **not copied; losing them is accepted, no copy script**. After cutover an admin re-authorizes SolaX (sets `solax_oauth_enabled` again) and re-creates tenants if needed (goes into the cutover runbook). Mechanism **P4 "inert merge"**: the PG production compose requires a new `POSTGRES_PASSWORD` with no default, so merging fails closed and the MySQL stack keeps running; setting it in Dokploy and redeploying is the cutover. The room may execute it under conditions: only already-configured production access (no credential search/creation), runbook posted on #304 before any production change, MySQL backup per `docs/backup.md` and the MySQL DB/volume never dropped, cutover only after all sub-PRs are merged, final PR CI green plus independent review and the demo flow passed end to end on PG locally; then `/api/v1/health` and a demo-flow walk on production, rollback per runbook on failure; `POSTGRES_PASSWORD` strong, generated, stored only in Dokploy. Accepted effects: downtime during `migrate`, all users logged out, orphaned uploads, data created on PG lost on rollback.

**Consequences.** `core` files change in sub-PR 3 (separate `core` issue). Until the final merge, `main` still runs MySQL; this document describes the PostgreSQL target on `issue-304-postgres`.

## Observability (#302)
**Decision:** VictoriaLogs (logs) + VictoriaTraces (traces), fed by OpenTelemetry in the API and the worker. Local/dev, and production since #388 (`docker-compose.dokploy.yml`: private network only, 14d retention plus a 5GiB disk cap per service, api/worker do not depend on it; see `docs/deploy.md` "Observability in production").
- **Off by default in code and local dev** (`OBSERVABILITY_ENABLED=false`; the Dokploy production compose defaults it to `true`, #388): `src/instrumentation.ts` (first import of `main.ts`/`worker.ts`) returns before loading anything OpenTelemetry. On: `http`, `express`, `pg`, `ioredis` (BullMQ) and best-effort `socket.io` are instrumented; spans go over OTLP/HTTP to VictoriaTraces.
- **Ids:** `requestId` (`X-Request-Id`, "Mã theo dõi") is unchanged and is stored as the span/log attribute `request.id`; the OTel trace id comes from the SDK and is `traceId` in logs. No web `traceparent`. Persisted logs (`app_logs`, `GET /logs?traceId=`), support reports and the web UI are untouched and keep using `requestId`.
- **Queue:** the producer stores the W3C context as `traceCarrier` in the job data; the worker runs the job as a `bullmq.job` consumer span in the same trace (core hooks `setJobContextPropagator`, `setLogTraceProvider`; no core change).
- **Logs:** the same redacted `AppLogger` records (second `onRecord` hook) go to VictoriaLogs `/insert/jsonline` with `traceId`, `spanId`, `request.id`, `organizationId`, `userId`. Bounded in-memory queue (`OTEL_QUEUE_MAX`), short timeouts (`OTEL_EXPORT_TIMEOUT_MS`), a failed batch is dropped, nothing is awaited on the request path.
- **Data kept out of telemetry:** Redis command arguments (job payloads) are not recorded (command name only), URL query values become `[redacted]`, `pg` records SQL text without parameters, health and socket.io polling requests are not traced.
- **Shutdown:** the flush on SIGTERM/`beforeExit` is best-effort (bounded by the export timeout), so the last spans and logs may be lost.
- **Scheduler jobs:** jobs without a `traceCarrier` (repeatable schedules) have no root span, so their pg/Redis spans are dropped (`requireParentSpan`); their logs still ship to VictoriaLogs.
- **Known gaps:** socket.io message handlers have no request context, so their spans carry no `request.id`; the Next.js web app is not traced; `bullmq.job` spans are named after the job only when the handler touches pg/Redis.
- Images pinned in `docker-compose.yml` under profile `observability` (`victoria-logs v1.56.0`, `victoria-traces v0.13.0`); `@opentelemetry/sdk-trace` 3.x + `context-async-hooks`/`core` 3.x are used instead of `sdk-trace-node` 2.x, whose `api <1.10` range conflicts with `instrumentation-pg`.

## Conventions
Tables snake_case, entities PascalCase, props camelCase; PK BIGINT GENERATED BY DEFAULT AS IDENTITY (strings in DTOs); `TenantEntity` base for business tables; tenant indexes start with `organization_id`; telemetry hypertables (`telemetry_samples`, `vendor_readings`, `site_weather_samples`) are partitioned on `recorded_at` in 7-day chunks, every PK includes `recorded_at`, and secondary indexes include `(organization_id, …, recorded_at)`, plus `(site_id, recorded_at)` on `telemetry_samples`.

## Deploy
- **Production path is Dokploy (Docker Compose), `docs/deploy.md`.** The bullets below describe the alternative self-hosted PM2 + host Nginx path, which stays supported (`ecosystem.config.cjs`, `deploy/nginx/*`).
- Run migrations **once per release before `pm2 reload`** (`npm run migration:run` in `apps/api`); never on cluster start (concurrent instances race).
- Behind Nginx set `TRUST_PROXY=loopback` so the auth throttle keys on the real client IP; never `true` on an exposed API.
- Install `deploy/nginx/dt-energy-proxy-headers.conf` into `/etc/nginx/snippets/`; site config in `deploy/nginx/dt-energy.conf` (`/` → :3000, `/api/` → :3001, `/socket.io/` upgrade). `nginx -t` was checked offline on 2026-12-16 UTC (the `nginx:stable` image in a throwaway container, committed files unmodified, no stubs): syntax ok, test successful.
- Unverified owner steps for a self-hosted install (not run in #18, nothing was run on the production host): `pm2 start ecosystem.config.cjs` (web, api cluster, worker) and the `TRUST_PROXY=loopback` behaviour behind host Nginx.
- socket.io (`/realtime`, `apps/api/src/realtime`) under PM2 cluster mode: **TODO** before running >1 API instance — either Nginx/PM2 sticky sessions, or websocket-only transport plus `@socket.io/redis-adapter` (needed so `emitToOrg` from one instance, or from the worker, reaches clients on another). Single instance works as is.
- Env file lives outside the repo (`DT_ENV_FILE`, default `/etc/dt-energy/.env`). Backups: `docs/backup.md`.

## Consequences
- Infra required for dev and tests: `npm run db:up` (PostgreSQL + Redis).
- The in-memory demo module (`apps/api/src/demo`) is transitional until customers/sites/alerts/tickets move into the database.

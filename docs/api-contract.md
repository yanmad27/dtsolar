# helio-hub API contract v1 (Lead-owned; change only via Lead)

Official stack (set by the product owner): Next.js/React web (port 3000), NestJS + TypeORM + mysql2 API (port 3001, global prefix /api/v1), MySQL 8 (utf8mb4, UTC), Redis + BullMQ + separate worker process, socket.io, local file storage outside source tree, JWT + refresh, RBAC, multi-tenant. PM2 + Nginx (/ -> :3000, /api/ -> :3001, /socket.io/ upgrade). AI = stub behind an interface in Nest (Python later).

Repo layout: apps/api (Nest; also src/worker.ts entry), apps/web (Next App Router), packages/shared (`@dt/shared`: DTO types, enums, permission codes, Vietnamese labels; compiled to dist so the compiled Nest app and worker resolve it without tsx). docker-compose.yml (mysql:8, redis:7). Vietnamese UI.

IDs: BIGINT UNSIGNED in DB, serialized as decimal STRINGS in all DTOs.

Auth:
- POST /api/v1/auth/login  body {organizationCode, email, password}
  -> 200 {accessToken, expiresIn (seconds), user: UserDto}; also sets refresh cookie.
- POST /api/v1/auth/signup  (public, throttled like login) body {organizationName, organizationCode, fullName, email, password}
  -> 201 {accessToken, expiresIn, user} (identical to login) + refresh cookie. One transaction creates the organization, default roles (OWNER/MANAGER/TECHNICIAN/VIEWER from ROLE_PERMISSIONS), the OWNER user and the first refresh family. organizationCode is trimmed + upper-cased and must match [A-Z0-9_-]{2,32}; email trimmed + lower-cased; password 8 chars min and 72 UTF-8 BYTES max (bcrypt truncates beyond 72 bytes; multibyte Vietnamese letters count 2-3 bytes). Reserved codes (env SIGNUP_RESERVED_CODES, default DTSOLAR,DEMO2,ADMIN,SYSTEM,DEMO,ROOT,API) also return 409. Organizations have `is_demo` (set only by the seed; carried as JWT claim `demo`); the simulated DTSOLAR demo data is served only when is_demo is true. The seed refuses to run if DTSOLAR/DEMO2 exists with is_demo=0. Duplicate code (incl. soft-deleted) -> 409 "Mã doanh nghiệp đã tồn tại..."; validation -> 400 standard envelope.
- POST /api/v1/auth/refresh  (reads cookie) -> 200 {accessToken, expiresIn, user}; rotates cookie.
- POST /api/v1/auth/logout   -> 204; revokes refresh token family, clears cookie.
- GET  /api/v1/auth/me (Bearer) -> UserDto
- UserDto = {id, organizationId, organizationCode, organizationName, email, fullName, role: RoleCode, permissions: PermissionCode[]}
- Access token: JWT (HS256, secret from env, ~15 min) sent as `Authorization: Bearer`. Web keeps it in memory only.
- Refresh token: opaque random, httpOnly cookie `dt_refresh`, Path=/api/v1/auth, SameSite=Lax, Secure in production, ~7 days. Stored hashed (sha256) in refresh_tokens with family_id; rotation on every refresh; presenting a revoked/rotated token revokes the whole family (replay). Web performs single-flight refresh on 401, then retries once; on failure -> /login.
- Demo login: organizationCode DTSOLAR, admin@dtsolar.vn / demo123 (demo values, not secrets; seed only).
Tenancy: organizationId comes ONLY from the verified JWT, never from the request body/query. A tenant guard sets request.tenant; repositories filter by organization_id. Cross-tenant access -> 404.
RBAC: roles are tenant-scoped rows (organization_id, code, name, permissions JSON of PermissionCode). Seeded role codes: OWNER, MANAGER, TECHNICIAN, VIEWER. @RequirePermissions(...) decorator + guard; missing -> 403.
Errors: JSON {statusCode, error, message, details?}.
Health: GET /api/v1/health -> {status:'ok'|'degraded', db:'up'|'down', redis:'up'|'down', realtime:'ok'|'degraded'} (no auth; `realtime` = worker-event relay, does not change `status`).
Dashboard: GET /api/v1/dashboard (Bearer, dashboard:read) -> DashboardData (kpis, 7-day production+PR, plant status counts, recent alerts, `aiSuggestion` nullable, `simulated: boolean`). Tenant-backed (modules/reports). `kpis.customers` is the real count of the org's customers (all orgs, incl. DTSOLAR). Until sites/telemetry/alerts tables exist (D3-D5) every real org gets honest zeros / empty arrays / `aiSuggestion: null`, `simulated: false`. TRANSITIONAL: org DTSOLAR alone still receives the in-memory demo data for the other numbers with `simulated: true` (`aiSuggestion.siteId` is the demo slug until sites have ids).
Customers (modules/customers, D2). Permissions `customers:read` (OWNER, MANAGER, TECHNICIAN, VIEWER) and `customers:write` (OWNER, MANAGER); migration `CustomersPermissions` adds them to every existing org's roles (idempotent), signup picks them up from `ROLE_PERMISSIONS`. Org always from the JWT; another tenant's id → 404; ids are decimal strings; validation messages are Vietnamese (`details[]` carries per-field messages, `whitelist` strips unknown fields).
- `GET /api/v1/customers?q=&status=&type=&province=&page=1&pageSize=10` (`customers:read`; `pageSize` ≤ 100; `q` matches name/code/phone, LIKE wildcards escaped; ordered by name) → `{items: CustomerDto[], total, page, pageSize, summary: {total, enterprise, active, newLast7Days: {total, enterprise, active}}}`. `summary` covers the whole org, ignoring filters/paging.
- `GET /customers/:id` → `CustomerDto`; `POST /customers` (`customers:write`) body `CustomerInput` (`name` required; optional `code` — auto `KH-0001…` if omitted; `type` doanh_nghiep|ho_san_xuat|ho_gia_dinh; `status` active|inactive; taxCode, contactName, contactTitle, phone, email, address, province, notes) → 201; `PATCH /customers/:id` (partial; blank optional string → null) → 200; `DELETE /customers/:id` → 204 (soft delete; hidden from list/get/summary/dashboard). Duplicate `code` within the org → 409 (codes of soft-deleted customers stay reserved).
- `CustomerDto` also has `siteCount` (0) and `capacityMwp` (null) until sites exist (D3).
- The old demo `GET /customers` handler is removed.
AI: POST /api/v1/alerts/:id/analysis (Bearer) -> RootCauseAnalysis (ported stub; `alert-la1-output-drop` still works as the demo id until alerts move into MySQL).
Files: GET /api/v1/files/:id/download (Bearer; permission + org check) — web downloads via authenticated fetch -> blob, never a plain link.

Schema conventions: tables snake_case, entities PascalCase, props camelCase; PK BIGINT UNSIGNED AUTO_INCREMENT; TenantEntity base (organizationId, createdBy, updatedBy, createdAt, updatedAt, deletedAt soft delete) for business tables; `organizations` is NOT a TenantEntity (id, code unique, name, timestamps, deletedAt). Tenant indexes start with organization_id; users unique (organization_id, email). synchronize:false; migrations are the only schema truth; seeds idempotent.

## Known limits (accepted for now)
- Concurrent refresh from two tabs presenting the same refresh token is treated as replay: the whole family is revoked (the user is logged out). Web must keep refresh single-flight.
- Dead refresh-token families (revoked, or all tokens expired, more than `PURGE_RETENTION_DAYS` ago, default 7) are purged with their tokens by the worker job `maintenance.purge-refresh-tokens` (daily 03:00). Rotated tombstones of a family that still has a usable token are kept so replay detection keeps working.
- The transitional demo controller (alerts, tickets, technicians) has no DTO validation; it goes away when those areas move into MySQL.
- Login/refresh are rate-limited per IP (`AUTH_THROTTLE_LIMIT`, default 10/min); behind Nginx set `TRUST_PROXY=loopback` (Express `trust proxy`) so the bucket key is the real client IP from X-Forwarded-For; without it all clients share Nginx's IP and the header is ignored.
- Files: uploads are memory-buffered (up to 50 MB) with no per-org quota or upload rate limit (move to disk/streaming + quota later). `entityId` is verified against the caller's org through `FileLinkRegistry` (unknown `entityType` → 400, missing/foreign entity → 404; see docs/backend-core.md); an unregistered `entityType` is 400 even without `entityId` (such an upload is stored unlinked). New linkable types must be registered by their module. A crash between the disk write and the DB save can orphan a file (no sweeper yet).
- Guards are ws-aware (`ctx.getType()`), but Nest does not run global guards on gateways: every gateway with `@SubscribeMessage` handlers must use `@SecureGateway()` (enforced at boot). See docs/backend-core.md.

## Sites, devices, connectors (D3a, issue #32)
Permissions: `sites:read|write`, `devices:read|write` (OWNER/MANAGER read+write; TECHNICIAN/VIEWER read). Lists use the core envelope `{items,total,page,pageSize,summary}`; ids are decimal strings; cross-tenant or foreign ids -> 404.
- `GET /api/v1/sites` filters `q` (name/slug/code/address), `status`, `lifecycleStage`, `connectorVendor`, `customerId`, `province`; sort `name|capacityKwp|status|createdAt`; `summary` (ignores filters) = `{total, capacityMwp, deviceCount, byStatus}`. Item = SiteDto (`customerName`, `deviceCount`, `capacityKwp` number, `connectorVendor`, `connectorConfig`).
- `GET /api/v1/sites/:id` -> SiteDetailDto (`customer` + `devices[]`).
- `POST /api/v1/sites` body `{customerId, name, capacityKwp, slug?, code?, address?, province?, latitude?, longitude?, commissioningDate?, lifecycleStage? (tu_van|khao_sat|bao_gia|lap_dat|van_hanh|bao_tri), status? (dang_hoat_dong|giam_hieu_suat|su_co|ngung_hoat_dong), connectorVendor?, connectorConfig?, devices?[]}`. The site and all `devices[]` (mixed vendors) are created in ONE transaction; a bad device (e.g. duplicate serial) rolls back the site. `slug` defaults to the slugified name (`-2`, `-3`… on collision). Foreign `customerId` -> 404; duplicate slug/code/serial -> 409. -> 201 SiteDetailDto.
- `PATCH /api/v1/sites/:id` (null on a NOT NULL column -> 400), `DELETE /api/v1/sites/:id` -> 204 (soft-deletes its devices too; slug and serials stay reserved).
- `GET|POST /api/v1/sites/:siteId/devices`, `GET|PATCH|DELETE /api/v1/devices/:id`; device `{type: inverter|meter|datalogger, vendor, model?, serial (unique per org), ratedKw?, status: online|offline|warning}`. A device cannot move between sites.
- Connectors (mocked, deterministic, no network; `huawei_fusionsolar`, `growatt`, `deye`, `sungrow`): `GET /api/v1/connectors` (`sites:read`) -> `ConnectorInfo[]`; `POST /api/v1/connectors/test` (`sites:write`) body `{vendor, config}` -> `{vendor, ok, latencyMs, message, simulated: true}` (ok unless a required setting is missing or the station id starts with `FAIL`). `fetchTelemetry` is declared on `InverterConnector` for D4 and not implemented.
- `connectorConfig` is non-secret: a flat object of scalars (max 20 keys); keys matching `/pass|secret|token|key/i`, nested values or non-objects -> 400.
- `site` and `device` are registered `FileLinkRegistry` entity types.
- Cutover: demo `GET /plants`, `/plants/:slug`, `/plants/:slug/timeseries` are removed (404). `GET /dashboard` counts plants/capacity/status from `sites` for every org; for the DTSOLAR demo org `aiSuggestion.siteId` is the real decimal id of site `long-an-1` (the hint is dropped, never a slug, when that site is missing). `GET /customers` reports real `siteCount` / `capacityMwp` (MWp, 2 decimals; null with no sites). The remaining demo handlers (alerts, tickets, technicians) still read in-memory data keyed by plant slug (`plantSlug`) until D5/D6.
- Customer `DELETE` returns 409 "Khách hàng còn công trình đang hoạt động" while it has active sites. Parent/child writes (site create/reassign, device create, site/customer delete) run in one transaction under a `SELECT … FOR UPDATE` lock on the parent row, so a delete and a concurrent create serialize.
- `connectorConfig` keys must be declared by the vendor connector's `configFields` (unknown key, a key from another vendor, a config without a vendor -> 400); keys are NFKC-checked, max 64 chars, no control/zero-width/separator characters.
- Later slices: site/device `status` become server-owned once telemetry/alerts land (D4/D5); clients must not rely on writing it.
- Known limits: no FK constraints from `sites.customer_id` / `devices.site_id` (integrity is enforced in the service and tests); no telemetry (D4).

## Files
- POST /api/v1/files  (`files:write`) multipart/form-data: `file` (max 50 MB, else 413), `module` (whitelist: customers, leads, surveys, quotations, projects, sites, inventory, documents, devices, alerts, tickets, maintenance, reports, general), `entityType` (`[a-z0-9_-]{1,50}`), optional `entityId` (decimal string). -> 201 `{id, module, entityType, entityId, originalName, mimeType, fileSize, createdAt}`. Stored at `${STORAGE_ROOT}/organizations/{orgId}/{module}/{yyyy}/{mm}/{uuid}.ext` (`STORAGE_ROOT` absolute; default `~/.dt-energy/storage`; never inside the repo). The stored path is never exposed.
- GET /api/v1/files/:id/download  (`files:read`) streams the file as `attachment` (RFC 6266 filename + `filename*`), `nosniff`, `no-store`. Another tenant's or unknown id -> 404. There is no static/public file route.
- Permissions: OWNER/MANAGER/TECHNICIAN read+write, VIEWER read only.

## Realtime (socket.io)
- Namespace `/realtime` (path `/socket.io`). Handshake: `io(origin + '/realtime', { auth: { token: <access JWT> } })`. Missing/invalid/expired token -> `connect_error` with message `unauthorized`. The server disconnects the socket when the JWT expires (`exp`); the client must reconnect with a fresh token. On connect the socket joins room `org:{organizationId}` (from the JWT only). Server code emits with `RealtimeService.emitToOrg(orgId, event, payload)`. Cluster mode needs a Redis adapter or sticky sessions (docs/stack.md).

## Background jobs (worker)
- Separate process `apps/api/src/worker.ts` (`npm run dev:worker` / `start:worker`, PM2 `dt-energy-worker`), BullMQ on Redis (`REDIS_HOST`/`REDIS_PORT`), queue `maintenance`.
- Job `maintenance.purge-refresh-tokens` `{retentionDays?}` deletes dead refresh-token families (tokens + family rows) older than N days; scheduled daily 03:00 and enqueueable via POST /api/v1/maintenance/jobs/purge-refresh-tokens (`system:jobs`, OWNER only) -> 202 `{jobId}`.
- Migration `OrgIsDemo` promotes any existing `DTSOLAR`/`DEMO2` org to `is_demo=1` by code. On any database that was exposed to the pre-fix signup (which allowed those codes), verify by hand who owns those orgs BEFORE migrating.
- `SIGNUP_RESERVED_CODES` replaces (does not extend) the default reserved-code list; include `DTSOLAR` and `DEMO2` when overriding it.
- Customer codes are unique per org including soft-deleted rows (a deleted customer's code cannot be reused); customers have no restore endpoint yet.

## List endpoints & errors (core, see `docs/backend-core.md`)
All list endpoints accept `q, page (1..100000), pageSize (1..100), sort, order` (+ feature filters; `sort` is whitelisted, unknown keys fall back to the default) and return `{items, total, page, pageSize, summary?}`. Errors stay `{statusCode, error, message, details?}` with Vietnamese messages from the central catalogue (`core/errors.ts`).

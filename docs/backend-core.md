# Backend core (issue #1)

Core = `apps/api/src/core/**`, `apps/api/src/common/**`, `apps/api/src/database/migrations/helpers/**`, `packages/shared/src/core/**`
(CODEOWNERS-protected, `core-guard` needs the `core` label). Feature code **uses** core and never edits it. Need something? Open a `core` issue first.
Reference implementation: `apps/api/src/modules/customers`.

## What core gives you
| Need | Use |
|---|---|
| Tenant/audit/soft-delete columns | `TenantEntity` (`core/tenant.entity.ts`): `organizationId, createdBy, updatedBy, createdAt, updatedAt, deletedAt` |
| Org-scoped service | `extends TenantCrudService<E>` (`core/tenant-crud.service.ts`): `queryOwned(u, qb => …)` → `OwnedQuery` (`getMany/getOne/getCount/getManyAndCount/getRawOne/getRawMany/getPage`): inside `build` add any conditions/joins/order (any where form, `where`/`orWhere` allowed); core wraps ALL caller wheres in one bracket group and ANDs `<alias>.organization_id = :__tenant_<random>` at execution time on its own clone; non-SELECT queries or a changed main alias are rejected. Never keep/return the builder. Joined tenant tables must be constrained in the join condition, `findOwned(u, id)` (404 for missing/other tenant/malformed id), `assertOwned(Entity, id, u)` for foreign ids in bodies (404), `createOwned` (insert-only; id/org/audit stripped from caller data), `updateOwned(u, id, patch)` (404 if not owned; protected fields ignored), `softDeleteOwned`, `getPage(q, opts)` on the query; unique-key violations → 409 with `duplicateMessage` |
| Tenant source | only `@CurrentUser()` / `@CurrentOrg()` (verified JWT). Never read an org id from body/query/params |
| Errors | `appError('NOT_FOUND' \| 'CONFLICT' \| 'VALIDATION' \| 'FORBIDDEN' …, message?)` from `core/errors.ts` (central Vietnamese catalogue `ERRORS`). Wire shape stays `{statusCode, error, message, details?}` (filter in `common/`) |
| List envelope | `{ items, total, page, pageSize, summary? }` = `ListResponse<T,S>` (`@dt/shared`), build with `envelope()` |
| Pagination/sort DTO | `PageQuery` (`q, page ≤ 100000, pageSize ≤ 100, sort, order`); extend with your filters. `paginate()`/`this.page()` applies a **sort whitelist** (`{ publicKey: 'alias.column' }`, unknown keys → default) and a stable `id` tiebreak |
| LIKE | `ciLike(col, param)` + `likeContains(term)` (accent/case-insensitive, escaped, NFC) / `escapeLike` – always escape user input |
| Validators | `trim`, `blankToNull`, `notNull` (NOT NULL columns: explicit `null` → 400), `IsDecimalId`, `isDecimalId` (IDs are decimal strings that fit PostgreSQL `bigint`, ≤ 9223372036854775807; larger values are rejected like malformed ids (404/400) instead of reaching PG as 22003 → 500. `'0'` and leading zeros (≤ 20 chars) are still accepted; `DECIMAL_ID_RE` carries the same bound) |
| Default-deny | A route needs `@Public()`, `@AuthOnly()` (any authenticated user) or `@RequirePermissions(...)`; otherwise **403**. Class + handler permissions are merged (all required). |
| Decorators/guards (`common/`) | `@Public`, `@AuthOnly` (any authenticated user), `@RequirePermissions(...)` (throws at boot on no args / unregistered codes), `@CurrentUser`, `@CurrentOrg` (work for HTTP and socket handlers); global JwtAuthGuard → TenantGuard → PermissionsGuard. Access is resolved fail-closed (`resolveAccess`): handler first, then class, the first level that declares anything decides; a level with `@RequirePermissions`/`@AuthOnly` is never public, so a class-level `@Public()` cannot open a handler that declares its own requirement |
| Access-token shape (`common/access-token`) | `isAccessTokenPayload(p)`: the single check that a *verified* JWT payload is a real access token (decimal-string `sub`/`org`, string `role`, `perms` string[], numeric `exp`; `orgCode`/`demo` optional). Used by `JwtAuthGuard` (HTTP → 401 `SESSION_INVALID`) and `RealtimeGateway` (handshake → `unauthorized`); never re-implement it inline. A new claim every token must carry is added here and in `AuthService.issue` together |
| Permission grants in migrations | `grantPermissions(q, {ROLE: [codes]})` / `revokePermissions` (`database/migrations/helpers/permissions.ts`) – idempotent, all orgs; revoke matches codes exactly (no JSON_SEARCH wildcards) |

## Shared package layout (`@dt/shared`)
- `src/core/**` (protected): `ErrorBody`, `ListResponse`, page bounds consts, `LabelMap`/`labelOf`, roles + the permission registry (`definePermissions`, `ROLE_PERMISSIONS`).
- `src/features/<feature>.ts` (free): DTOs, enums, Vietnamese labels, **and the feature's permissions**. Append one `export * from './<feature>'` line to `src/features/index.ts`.
- Legacy base permissions (`PermissionCode` enum: dashboard/alerts/tickets/users/files/system) live in `features/base-permissions.ts`.

### Permissions without editing core
```ts
// packages/shared/src/features/sites.ts
export const SitePermission = definePermissions(
  { READ: 'sites:read', WRITE: 'sites:write' },
  { MANAGER: ['sites:read', 'sites:write'], TECHNICIAN: ['sites:read'], VIEWER: ['sites:read'] }, // OWNER always gets everything
);
```
`ROLE_PERMISSIONS` is a live view over the registry (used by seed + signup, so new orgs get your codes). **Existing orgs** need a grant migration (below).

## How to add a feature module (step by step)
1. **Shared** – `packages/shared/src/features/<feature>.ts`: enums (`as const` arrays + labels), `XxxDto`, `XxxInput`, `XxxListResponse = ListResponse<XxxDto, Summary>`, `XxxPermission`; add the export line to `features/index.ts`.
2. **Entity** – `apps/api/src/database/entities/<x>.entity.ts`: `extends TenantEntity` (from `../../core/tenant.entity`); tenant indexes start with `organizationId`; unique codes are `(organizationId, code)`.
3. **Migration** – `npm run migration:generate -w @dt/api -- src/database/migrations/<Name>` (migrations are the only schema truth; `synchronize: false`; never edit an applied one).
4. **Grant migration** – new file, e.g.
   ```ts
   import { grantPermissions, revokePermissions } from './helpers/permissions';
   const G = { OWNER: ['sites:read','sites:write'], MANAGER: ['sites:read','sites:write'], TECHNICIAN: ['sites:read'], VIEWER: ['sites:read'] };
   export class SitesPermissions<ts> implements MigrationInterface {
     name = 'SitesPermissions<ts>';
     up = (q: QueryRunner) => grantPermissions(q, G);
     down = (q: QueryRunner) => revokePermissions(q, G);
   }
   ```
5. **DTOs** – `modules/<x>/<x>.dto.ts`: validators from `core/validators`, list query `extends PageQuery`; messages in Vietnamese; required columns use `@notNull()` on update DTOs.
6. **Service**
   ```ts
   @Injectable()
   export class SitesService extends TenantCrudService<Site> {
     protected readonly notFoundMessage = 'Không tìm thấy công trình';
     protected readonly duplicateMessage = 'Mã công trình đã tồn tại';
     protected readonly alias = 's';
     constructor(@InjectRepository(Site) repo: Repository<Site>, ) { super(repo); }
     async create(u: AuthUser, dto: CreateSiteDto) {
       await this.assertOwned(Customer, dto.customerId, u, 'Không tìm thấy khách hàng'); // cross-entity refs → 404
       return toDto(await this.createOwned(u, dto));
     }
     async list(u: AuthUser, q: ListSitesQuery) {
       const { rows, total, page, pageSize } = await this.queryOwned(u, (qb) => {
         if (q.q) qb.andWhere(ciLike('s.name', ':l'), { l: likeContains(q.q) });
       }).getPage(q, { sortable: { name: 's.name' }, defaultSort: 'name' });
       return envelope(rows.map(toDto), total, page, pageSize);
     }
   }
   ```
7. **Controller** – `@Controller('sites')`, every handler `@RequirePermissions(SitePermission.READ|WRITE)`, take `@CurrentUser() u`, delegate to the service; `DELETE` → `204`.
8. **Module** – register in `app.module.ts` (and the entity in `database.module`/data-source entity list as customers does).
9. **e2e test checklist** (`apps/api/test/<x>.e2e-spec.ts`, model on `customers.e2e-spec.ts`): 401 without token; 403 per role lacking permission; CRUD happy path; validation 400 (null on required, bad ids, page bounds); **cross-tenant read/update/delete → 404 and foreign-id reference in a body → 404**; list envelope + LIKE with `%`/`_`; soft delete hides the row; audit fields set; grant migration idempotent and equal to `ROLE_PERMISSIONS`.
10. **Web** follows `docs/ui-core.md`; docs: add endpoints to `docs/api-contract.md`.

## Decisions (Lead, issue #1)
1. Shared core is `packages/shared/src/core/**` only; features live in `src/features/**` (CODEOWNERS, `core-guard` regex and CLAUDE.md updated).
2. Permissions are extended from the feature's own file through the registry; grants for existing orgs via migration helper. The applied `CustomersPermissions` migration is left untouched.
3. Tenant base is `TenantCrudService` + `assertOwned`; errors/pagination/validators under `core/`.
4. `apps/api/test/env.ts` **forces** `AUTH_THROTTLE_LIMIT=1000` (a copied `.env.example` sets 10 and would break e2e); `throttle.e2e-spec.ts` sets its own low value.
5. Unit tests: `apps/api/src/core/*.spec.ts` (jest picks up `src/**/*.spec.ts` as well as `test/*.e2e-spec.ts`).

## Notes
- `stripProtected` in `createOwned`/`updateOwned` is a **denylist** of server-controlled columns only. FK/relation ids from a body (e.g. `customerId`) are NOT checked by it: call `assertOwned(Entity, id, u)` for each.
- `OwnedQuery` relies on TypeORM 0.3.x `expressionMap` (wheres/queryType/aliases); `test/core.e2e-spec.ts` pins the behaviour (bypass cases: parameter override, clone, function conditions, delete/update/from).

## Infrastructure helpers (issue #2)
All exported from `core/index.ts` unless noted. Features never read `process.env`, build loggers, `new Queue/Worker`, touch Redis or hand-roll file linkage.

### Config
Inject `AppConfig` (class token from `config/config.module`, same shape as `AppEnv`): `constructor(private readonly cfg: AppConfig) {}`. New keys are added in `config/env.ts` (validated at boot, fail fast). A spec fails if feature code mentions `process.env`. Logging keys: `LOG_FORMAT=json|pretty` (default json in production), `LOG_LEVEL=error|warn|log|debug|verbose`. Queue isolation: `QUEUE_PREFIX` (default `dtsolar-<DB_NAME>`, `cfg.queuePrefix`) is the BullMQ `prefix` of every Queue/Worker/scheduler made by `QueueProducer`/`QueueProcessor` and the suffix of the realtime channel; use the same prefix for anything you build by hand (`new QueueEvents(name, { prefix })` in tests). Tests get a unique `jest-<pid>-<rand>` prefix per file from `test/env.ts` and delete only their own keys with `purgeOwnQueueKeys`. Redis: `REDIS_HOST`, `REDIS_PORT`, optional `REDIS_PASSWORD`, `REDIS_TLS=false`. The access log line contains method, path without query string, status and duration only (never headers, cookies, query or body).

### Logging
`app.setup.ts` installs `AppLogger` (JSON, one object per line: `ts, level, context, msg, requestId, organizationId, userId, jobId, jobName, stack?`) and a middleware that sets/propagates `X-Request-Id` and writes one access line per response. Use plain `new Logger('X')`; ids come from the ambient `RequestContext` (AsyncLocalStorage): guards add org/user after JWT verification, the queue base adds job ids. `runWithContext` / `setContext` / `currentContext` in `core/request-context.ts`. Limit: socket message handlers run outside the context (no request id), org/user are still logged by guards only via `setContext` when a context exists.

### Tracing and log hook (issue #211)
- **One trace id = the request id.** The web client may send `X-Request-Id` and `X-Session-Id` (both must match `^[\w.:-]{8,64}$`, otherwise a UUID is generated / the session id is dropped; the session id is a label, never auth). The middleware puts them in the ambient `RequestContext` (`requestId`, `sessionId`), echoes `X-Request-Id`, and the access log carries `fields: {method, path, status, durationMs}`.
- **Error bodies** carry `traceId` (= `currentContext().requestId`, `ErrorBody.traceId?` in `@dt/shared`). 5xx are logged through the redacting logger with `fields.status`.
- **Body-parser errors** (oversize → 413 «Dữ liệu gửi lên quá lớn», malformed JSON/other parser 4xx → 400 «Dữ liệu gửi lên không hợp lệ») use the standard body with `traceId` on every route: `setupApp` registers the filter via `useGlobalFilters` (Nest's app-level error layer ignores `APP_FILTER`) and maps JSON `SyntaxError` before Nest does. Only 4xx with `expose === true` or a known parser `type` are mapped; other non-`HttpException` errors stay 500. Raw parser text is never returned.
- **Jobs:** `enqueue` copies `requestId`, `userId`, `sessionId` from the ambient context into `JobMeta` (never from the job input); `QueueProcessor.run` restores them, and the worker `completed`/`failed` log lines run inside the same context, so a failed job line carries the request id.
- **Redaction:** every log `msg`, `stack` and `fields` goes through `redactValue` from `@dt/shared` (`core/redact.ts`: `redactValue`, `redactString`, `sanitizeUrl`, `neutralizeText`, `isSensitiveKey`). Keys are matched on whole tokens (camelCase/snake/kebab): `password, token, authorization, cookie, api key, jwt, otp, card…` are masked; `sessionId`, `traceId`, `discard`, `cardinality` are not. Strings are scanned for `Bearer …`, JWTs, `sk-ant-…`, GitHub/AWS/Slack tokens, `key=value` pairs, URL credentials and long hex/base64 runs. `pii: true` additionally masks e-mails and VN phones. Limits: depth 6, strings 2000, 100 keys, 200 items; circular-safe, idempotent, never throws.
- **Trace-context hooks (#305, for observability features such as #302):** core has no OpenTelemetry dependency; a feature module plugs one in at boot. `setLogTraceProvider(() => ({ traceId?, spanId? }) | undefined)` (`core/logging.ts`; `undefined` clears): `AppLogger` adds `traceId`/`spanId` to every JSON line (pretty: `trace=`/`span=` tags) when the provider returns them. They are not added to `LogRecord`/`onRecord`, and `requestId` ("Mã theo dõi", `X-Request-Id`, persisted `traceId`, `GET /logs?traceId=`) is unchanged, so the JSON `traceId` is the SDK trace id, not the request id. `setJobContextPropagator({ inject(): Record<string,string> | undefined, extract<T>(carrier, run: () => T): T })` (`core/queue.ts`): `enqueue` stores `inject()` as `traceCarrier` in the job data (omitted when empty); `QueueProcessor.run` and the completed/failed listeners run inside `extract(carrier, …)`. Defaults are no-ops (output and job payloads identical to before). A throwing provider/`inject`/`extract`, or an `extract` that never calls `run`, never breaks logging, enqueue or the job (the job still runs once); errors thrown by the handler itself still propagate. The carrier is treated as opaque and untrusted; ids for tenancy still come only from the verified fields.
- **`LoggerOptions.onRecord(rec: LogRecord)`** is called after each emitted line with the redacted record (`ts, level, context, msg, requestId, sessionId, organizationId, userId, jobId, jobName, fields?, stack?`). It must be cheap (buffer, do not await); exceptions and rejections are swallowed and a log call made from inside the hook, also after an `await`, is not passed to the hook again (AsyncLocalStorage guard, no recursion). Nothing is persisted by core.

### Queues (`core/queue.ts`)
```ts
// API side – producer
@Injectable() export class SitesQueue extends QueueProducer {
  constructor(@Inject(AppConfig) cfg: AppConfig) { super(SITES_QUEUE, cfg); }
  enqueueAnalyze(user: AuthUser, alertId: string) {
    return this.enqueue('alerts.analyze', { alertId }, { user, jobId: `alerts-analyze-${alertId}` }); // org from the verified user
  }
}
// worker side – consumer; add to WorkerModule.providers
@Injectable() export class SitesProcessor extends QueueProcessor {
  protected readonly queueName = SITES_QUEUE;
  protected readonly handlers = { 'alerts.analyze': async ({ data, requireOrganizationId }) => { const org = requireOrganizationId(); … } };
  constructor(cfg: AppConfig) { super(cfg); }
}
```
- Defaults: 3 attempts, exponential backoff from 2 s, keep last 100 completed / 500 failed. Override per call.
- **Jobs must be idempotent** (retries and duplicates happen): upsert / set-state, never blind increment. `jobId` dedupes while the job exists in Redis (BullMQ forbids `:` in ids). Throw `UnrecoverableError` for permanent failures.
- Tenant: the producer copies `organizationId` from the verified user into the payload; handlers call `requireOrganizationId()` and scope every query by it. System jobs have no org. `schedules` upserts repeatable jobs.
- Example: `modules/maintenance` (`MaintenanceQueueService`, `MaintenanceProcessor`, job `maintenance.purge-refresh-tokens`). Tests: `test/queue.e2e-spec.ts`.

### Realtime (`core/realtime.ts`, `realtime/`)
Inject `RealtimeEmitter` in API **and** worker code: `await emitter.emitToOrg(orgId, 'ticket.updated', payload)`.
- API: local socket.io emit to room `org:<id>`. Worker: publishes `{organizationId, event, payload}` on Redis channel `dt:realtime:org-events:v1:<QUEUE_PREFIX>` (`realtimeChannel(prefix)`), so an API only relays events from workers of the same database; `RealtimeRelay` (API) validates it (decimal org id, event name) and emits into the room. The relay never blocks API boot: with Redis down it logs one error, keeps retrying and re-subscribes on reconnect; `GET /health` shows `realtime: "ok"|"degraded"` (overall `status` is unaffected). Messages with a malformed envelope, non-decimal org id or an event name outside `^[a-z][a-z0-9_.:-]{0,63}$` / on the reserved list (`connect`, `disconnect`, `error`, `newListener`, …) are dropped and logged; delivery is wrapped in try/catch so a bad message never stops later ones.
- Typing: declare server→client events by augmenting `RealtimeEventMap`, client→server messages by augmenting `RealtimeClientMessageMap` (`declare module '../../core/realtime' { interface RealtimeEventMap { 'ticket.updated': {...} } }`).
- Socket handlers: put `@SecureGateway()` (`common/ws-security`) on the `@WebSocketGateway({ namespace: '/realtime' })` class: Nest does **not** apply the global APP_GUARD guards to gateways, so it attaches JwtAuthGuard → TenantGuard → PermissionsGuard, which read `socket.data.user` (set from the verified handshake JWT; the token expiry is re-checked per message). Every `@SubscribeMessage` needs `@RequirePermissions`/`@AuthOnly` (default-deny); `@CurrentUser()`/`@CurrentOrg()` work. A gateway with handlers (own or inherited) and no `@SecureGateway()` refuses to boot (`GatewayGuardCheck`). Guard errors reach the client as the `exception` event with the standard `{statusCode, error, message}`. Global ValidationPipe does not apply to gateways: add `@UsePipes(new ValidationPipe({ whitelist: true }))`.
- Out of scope: socket.io cluster adapter / sticky sessions (a Redis relay already works per API instance, but each instance only reaches its own sockets).

### File attachment (`core/file-links.ts`)
`FileLinkRegistry.register('site', Site)` in your module's constructor declares a linkable `entityType`. `FileLinkService.assertLinkable(user, type, id)` (unknown type → 400, missing/malformed/foreign id → 404) runs on `POST /files` whenever `entityId` is sent, before anything is written; `FileLinkService.link(user, fileId, type, id)` re-points an existing file after checking both the file and the entity. Registered now: `customer`. `POST /files` rejects any unregistered `entityType` (400) even without `entityId`; an upload without `entityId` is stored unlinked.

**Listing and deleting by entity** (`modules/files`): `GET /files?entityType=&entityId=` (`files:read`, both params required) runs `assertLinkable` first (unregistered type → 400; missing/malformed/foreign entity → 404, indistinguishable) and returns `{ items: FileDto[], total }` newest first (`items` max 200, `total` = all matches; no `relativePath`). `DELETE /files/:id` (`files:write`) → 204: the file must belong to the caller's org (else 404) and, when linked, its entity is re-checked with `assertLinkable`; an unlinked file (`entityId` null) can only be deleted by its uploader; a linked file whose entity is gone stays deletable by any `files:write` user of the org (orphan cleanup); it is a soft delete (row hidden from list/download, blob kept on disk). Per-entity authorization: `registry.register(type, Entity, { canAccess: (user, entityId) => boolean | Promise<boolean> })`. `assertLinkable` (upload link, list) runs it after the org check and download/delete of linked files run it too (`FileLinkService.assertAccess`); `false` → 404. `canAccess` must tolerate a missing or soft-deleted entity (return true for owners of the file, or decide by id only): download and delete of orphaned files call it with an entity that may no longer exist. **`ticket` (F2) must register a `canAccess` that limits technicians to their assigned tickets.** Without a rule, any user with `files:read` in the org can read the files of any entity of that type. `FileDto` and `FILE_MAX_BYTES` come from `@dt/shared`. Features register their type (`registry.register('ticket', Ticket)`) – listing then works with no further code.

## Known limits
- `PermissionCode` (enum) now covers only legacy base codes; feature codes come from their `XxxPermission` objects. Permission types are `string`.
- Error catalogue keeps the wire body unchanged (no machine `code` field).
- Registry is populated by importing the feature file (via `@dt/shared` barrel) – always import from `@dt/shared`.
- Socket message logs have no request id (no AsyncLocalStorage scope around socket events).
- Redis must stay on a private network. `REDIS_PASSWORD` / `REDIS_TLS=true` are supported for every client (API, worker, queues, relay, health) but are not a substitute for network isolation.

## Demo clock (`core/clock.ts`)

`Clock.now(organizationId?)` is async and resolves the org's "now": `organizations.demo_now` (nullable timestamptz) when set, else real time. It is FIXED: it never advances and re-seeding does not move it. Without an organization (system code) or with a non-numeric id it returns real time. Inject `Clock` and `await this.clock.now(u.organizationId)` wherever an org is in scope (telemetry, detection, tickets, dashboard, monitoring); never call `new Date()` for business time. Jobs resolve per site org (`TelemetryProcessor.refreshAll` reads each site's org clock; an explicit `now` argument overrides, for tests). `generateSite({ clock })` accepts a sync or async reader. Real-time wall clock stays correct for non-business timing (cooldowns, token expiry).

`Clock.snapshotNow(organizationId?, manager?)` is the cutoff for "rows that exist now" snapshots (KPI counts and summaries comparing `created_at <= cutoff`). Demo org: the frozen `demo_now`, same as `now()`. Real-clock org: the DB's UTC time rounded UP to the next millisecond (JS `Date` holds ms, the DB stores microseconds), because `created_at` is stamped by the DB; Node's clock could be behind it and drop just-created rows. Use it for snapshot cutoffs only; business time stays `now()`. `deleted_at`/window boundaries derive from the same value (`asOf = min(until - 1ms, cutoff)`). It covers rows stamped at or before its own SELECT; the session timezone is pinned to UTC by the data source; the cutoff is `clock_timestamp()` rounded up to the next millisecond.

`GET /auth/me` returns `MeDto` = `UserDto` + `orgNow` (ISO, UTC). Seeding a value (DTSOLAR = 20/01/2025 12:45 UTC+7 = `2025-01-20 05:45:00` UTC) is the seed's job, not this module's.

Clock rules (review repairs): inside a transaction pass its manager (`clock.now(org, m)`) so no second pool connection is taken; jobs/batches use `orgClock(clock, org)` (demo_now read once, real time computed fresh); cooldowns and throttles (e.g. `AlertDetectionService.wall`) use the wall clock, never org time, so a frozen demo org's cooldown still expires.


## PostgreSQL helpers (#304)

- `isDupKey(e)`: SQLSTATE `23505` (reads `QueryFailedError.driverError.code`, or `code` on a raw pg error). Inside a transaction a failed statement aborts it: use a SAVEPOINT or `ON CONFLICT DO NOTHING` when you must continue.
- `dupKeyConstraint(e)`: the violated constraint/index name for a 23505 (else `undefined`); use it to choose the 409 message instead of reading `driverError`.
- `ciLike(col, param)` (`core/pagination.ts`): `lower(f_unaccent(col COLLATE "C")) LIKE lower(f_unaccent(param)) ESCAPE '\'`. Bind `likeContains(term)` (escapes `\ % _`, NFC-normalises). `col` is a trusted expression; `param` is `:name` (QueryBuilder) or `$n` (raw). The param MUST come from `likeContains` (NFC + escape); stored data is assumed NFC. Needs `f_unaccent` from the baseline migration. Works on nondeterministic `ci_ai` columns (the `COLLATE "C"` strips it).
- `core/sql.ts` for raw SQL: `ph(n)`/`phs(count, start)` → `$n`; `quoteId`; `inList(col, n)` → `col = ANY($n::bigint[])` with the id array as ONE param (typed cast required; empty array matches nothing; ids must already be validated with `isDecimalId`, a non-numeric value raises 22P02 → 500); `upsertSql(table, cols, conflictCols, { doNothing?, update?, returning? })` → `INSERT … ON CONFLICT (…) DO UPDATE SET c = EXCLUDED.c | DO NOTHING`, params in `cols` order. `upsertSql` limits: `doNothing` + `returning` returns no row on conflict; it cannot target partial/expression unique indexes (`ON CONFLICT … WHERE` unsupported). Prefer QueryBuilder; these are for `query()` sites.
- `Clock`: `demo_now` is read as a `Date` (timestamptz); `snapshotNow` uses `clock_timestamp()` rounded up to the ms.
- `TenantEntity`: `bigint` identity PK (`BY DEFAULT`), `timestamptz` audit columns. DATE columns arrive as `'YYYY-MM-DD'` strings via the pool-scoped parser in `database/data-source.ts`.
- Migration helpers `grantPermissions`/`revokePermissions` read-modify-write `roles.permissions` (jsonb) in JS.

# Deploy (Dokploy, Docker Compose)

This is the production deploy path. PM2 + host Nginx (`ecosystem.config.cjs`, `deploy/nginx/*`, `docs/stack.md` Deploy) is the alternative self-hosted path.

Production stack: `docker-compose.dokploy.yml` + `Dockerfile` (targets `api`, `web`). Services: `postgres` (`timescale/timescaledb:2.32.3-pg17`), `redis:7`, `migrate` (one-shot), `api`, `worker`, `web`.
Production runs this PostgreSQL stack once the #304 cutover is done; it is armed in Dokploy (`POSTGRES_PASSWORD`) before the final merge, see [PostgreSQL cutover](#postgresql-cutover-304-p4).
Named volumes: `pg_data`, `redis_data`, `storage_data` (uploaded files, mounted at `/data/storage` in api and worker). `mysql_data` is still declared but unused: it is the #304 rollback data, never remove or prune it until the rollback window closes.
The `worker` must run as a single instance (one container, PM2 fork with `instances: 1`): the `support` queue relies on one consumer for the ≥ 1 s spacing of GitHub writes and the `attempt_epoch` re-enqueue safety.

## PostgreSQL cutover (#304, P4)
Order: **arm in Dokploy before the final merge**; the merge's auto-deploy is the cutover. The `${POSTGRES_PASSWORD:?}` guard in the compose file is only a safety net: an accidental merge before step 2 cannot start PostgreSQL without a password. How Dokploy handles that failure is not relied on. Backup commands: [backup.md](backup.md) (§1 MySQL, §1b PostgreSQL).
1. Before anything else: take the MySQL backup (backup.md §1) and a copy of `storage_data` (backup.md §2), and check them. No backup means stop; production stays on MySQL.
2. In Dokploy, BEFORE the merge (the running MySQL stack ignores these until its next deploy; hard freeze: no other merge to main and no manual Redeploy between arming and the merge, because any such deploy would restart MySQL with the new `QUEUE_PREFIX` and the cleared `DEMO_RESET_TOKEN`, stranding queued jobs under the old prefix; if that happens, restore the original prefix or flush Redis):
   - Set `POSTGRES_PASSWORD`: strong, generated, only in Dokploy, never in the repo, issues or logs. Keep `DB_NAME` and `DB_USER`. The value is applied only when `pg_data` is first initialised: if the first redeploy fails after postgres has initialised, retry with the SAME value. To change it, recreate this project's new, still-empty `pg_data` volume first. Never touch `mysql_data`.
   - Clear `DEMO_RESET_TOKEN`; confirm `SEED_DEMO` is not `false` (the new database needs the seed).
   - BullMQ: MySQL-era queued jobs are discarded (their ids are MySQL ids), so set a new `QUEUE_PREFIX` (or flush Redis at cutover). Record the original value (empty means `dtsolar-<DB_NAME>`) for rollback.
3. Merge the final PR. Its auto-deploy is the cutover: images build first, then `migrate` runs the PG baseline and the seed on the empty `pg_data`. The app is down meanwhile, all users are logged out, and uploads in `storage_data` become orphans (no rows reference them). If the cutover deploy fails at any stage, treat production as down: fix forward or roll back (step 6). Do not assume the old stack is still serving: the new compose has no `mysql` service, and Dokploy may remove it as an orphan.
4. Verify: `GET /api/v1/health` (db up) and the demo flow (login, site, alert, ticket).
5. After cutover: SolaX site 477 and its connection were lost as accepted by D13 (nothing restored; old data only in the unused `mysql_data` volume). On 2026-12-18 an admin recreated the real SolaX site 159 and its native connection (client_credentials) through the app; OAuth re-authorization is not possible yet (`solax_oauth_enabled` stays false, see `docs/STATUS.md`); re-create non-demo tenants if needed; update the production services in `docs/STATUS.md`.
6. Rollback: revert the merge and redeploy. The `mysql` service returns on the intact `mysql_data`; data created on PostgreSQL after the cutover is lost. Before redeploying, restore the ORIGINAL `QUEUE_PREFIX` value or flush Redis (this discards PG-era jobs, which carry PG ids). After a rollback `pg_data` stays initialised, so a later cutover attempt must reuse the same `POSTGRES_PASSWORD` or recreate that volume. Keep `DB_PASSWORD` and `MYSQL_ROOT_PASSWORD` in Dokploy for this. Never drop `mysql_data` or the MySQL database during the rollback window.

## Routing
One Dokploy domain (Traefik, HTTPS) → service `web`, port `3000`, path `/`. No path rules needed: `web` proxies `/api/*` and `/socket.io/*`
(including the websocket upgrade) to `api:3001` through the rewrites in `apps/web/next.config.mjs` (`API_ORIGIN` is baked at build, default `http://api:3001`).
Only `web` is exposed; api, postgres and redis stay on the private compose network.

## Migrations and seed
The `migrate` service runs on every deploy: `migration:run` then the demo seed. Both are idempotent (re-run verified: "No migrations are pending", seed OK), so no
"seed once" bookkeeping is needed. `migrate` mounts `storage_data` because the attachment seed writes file bytes under `STORAGE_ROOT`.

**`SEED_DEMO`** (default `true`; `false` runs migrations only). Redeploying with `SEED_DEMO=true` **restores the seed-owned demo fields**: role names and permissions of the demo orgs, demo users' full name and role, and the seeded demo sites' fields (and re-creates any missing seeded rows/attachment files). User-created records and all passwords (existing hashes are never touched) are kept. Set `SEED_DEMO=false` after the first deploy if the demo data will be edited by hand. `api` and `worker` start only after `migrate` completes successfully.

## Environment (set in the Dokploy app, never in the repo)
Required: `POSTGRES_PASSWORD` (the database and app password; new, no default), `REDIS_PASSWORD`, `JWT_SECRET` (random, ≥32 chars), `CORS_ORIGIN` (the public origin, e.g. `https://<host>`).
Optional: `DB_NAME` (default `dtsolar`), `DB_USER` (default `dtsolar`), `QUEUE_PREFIX` (default `dtsolar-<DB_NAME>`), `COOKIE_SECURE` (default `true`; set `false` only for plain-http testing), `TRUST_PROXY` (default `2`, see below).
`DB_USER` becomes the PostgreSQL superuser of the `postgres` service (the baseline runs `CREATE EXTENSION timescaledb/unaccent`). Legacy `DB_PASSWORD` and `MYSQL_ROOT_PASSWORD` are no longer read by the PG stack; keep them in the Dokploy env until the rollback window closes (the MySQL stack needs them).

### Vendor connections

`INTEGRATIONS_ENCRYPTION_KEY` is optional for existing/demo functionality and required to store native vendor credentials. Set a random 32-byte key as 64 hex characters, identical on API and worker; the compose shared env forwards it. Keep a private backup and preserve the key across redeployments. Do not rotate it without a credential re-entry plan. The current demo server is configured; no secret value is stored in this repo.

See [integration implementation and pilot runbook](integrations/implementation.md) for native Deye/Solis, authenticated bridge ingestion for other brands and pending hardware verification. Public demo organizations display setup but do not save real credentials or create vendor connections.

### Support chat, bug reports and persisted logs (all optional)
None of these is required: with nothing set the app runs, chat answers from canned text, and bug reports are stored and stay `pending`. Compose passes each through with an empty default (empty == unset). Values live only in the Dokploy env.

| Variable | Default | Notes |
|---|---|---|
| `LLM_BASE_URL` | unset | OpenAI-compatible endpoint, https (`/v1/chat/completions` is appended). AI is on only when this and the key are both set; otherwise canned chat / template summaries. |
| `LLM_API_KEY` | unset | Secret (sent as `Authorization: Bearer`, never logged). |
| `SUPPORT_MODEL` | `gpt-6-luna` | Chat model id on that endpoint; must support `response_format: json_schema` (used by the bug summarizer). |
| `SUPPORT_CHAT_PER_USER_HOUR` / `_PER_ORG_HOUR` / `_GLOBAL_HOUR` | 30 / 100 / 300 | Chat caps per hour (1-100000), counted in Redis and shared by all api instances. Over a cap, or Redis down, the reply is canned (no 429). |
| `SUPPORT_REPORTS_PER_USER_DAY` / `_PER_ORG_DAY` | 10 / 20 | Bug reports per day. |
| `SUPPORT_GITHUB_ISSUES_GLOBAL_DAY` | 50 | GitHub issues created per UTC day, all orgs. |
| `SUPPORT_DEMO_REPORTS_PER_ORG_DAY` | 5 | Per demo org; 0 = store only, never push. |
| `SUPPORT_TRACE_WINDOW_MIN` | 30 | Minutes of the reporter's session trace attached to a report (1-240). |
| `GITHUB_ISSUES_TOKEN` | unset | Secret. Fine-grained personal access token, **one repository (`yanmad27/dtsolar`), Issues: read and write**, nothing else. Unset = reports stay `pending` and are created once a token appears. |
| `GITHUB_APP_ID` | unset | GitHub App id (numeric). Used as the JWT `iss`. |
| `GITHUB_APP_CLIENT_ID` | unset | GitHub App client id. |
| `GITHUB_APP_INSTALLATION_ID` | unset | Installation id (numeric) of the App on `GITHUB_ISSUES_REPO`. |
| `GITHUB_APP_PRIVATE_KEY_BASE64` | unset | Secret. The App's PEM private key, base64-encoded on one line. |
| `GITHUB_ISSUES_REPO` | `yanmad27/dtsolar` | `owner/repo`. |
| `GITHUB_API_URL` | `https://api.github.com` | https only (tests point it at a fake server). |
| `GITHUB_APP_ID` | unset | GitHub App id. Consumed by code added separately; compose passes it to api and worker. |
| `GITHUB_APP_CLIENT_ID` | unset | GitHub App client id. Same as above. |
| `GITHUB_APP_INSTALLATION_ID` | unset | GitHub App installation id. Same as above. |
| `GITHUB_APP_PRIVATE_KEY_BASE64` | unset | Secret. Base64-encoded GitHub App private key. Same as above. |
| `SUPPORT_REPORT_LABELS` | `bug,from-app` | Comma-separated labels. |
| `SUPPORT_REPORT_RETENTION_DAYS` | 180 | Days before the worker clears a finished (`created`/`failed`) report's description, client events, server trace and summary (7-3650). The daily `logs.purge` job does it; id, status, GitHub link and timestamps stay. See the privacy note. |
| `LOG_PERSIST` | `true` | `false` stops writing `app_logs`. |
| `LOG_RETENTION_DAYS` | 14 | Days of `app_logs` kept (1-365). The worker purges older rows daily (`logs.purge`, 03:30 container time). |
| `LOG_FORMAT` | `json` in production, else `pretty` | `json` or `pretty`. Not passed by the compose file; set it only for local runs. |
| `LOG_LEVEL` | `log` | `error`, `warn`, `log`, `debug` or `verbose`. Not passed by the compose file. |
| `APP_VERSION` | `unknown` | Shown in reports; set to the release or commit (`[\w.+-]`, max 40). |

An invalid value (for example a non-numeric cap) stops api and worker at boot with the variable name in the error.

#### Operating the support features
- **Worker: one instance only** (see the header). The `support` queue also runs a sweeper every 5 minutes that re-enqueues pending reports (for example after a Redis outage or a missing GitHub token).
- **Chat.** Unset `LLM_BASE_URL`/`LLM_API_KEY` = canned answers. A response with `"mode": "canned"` means no answer came from the model for that reply (not configured, over a cap, Redis down, or the call failed: timeout 10 s, non-2xx, `length`/refusal). Set both in the Dokploy env and redeploy; `"mode": "ai"` means the model answered.
- **Third-party relay.** The endpoint is a third-party relay, so every chat turn and every bug-report summary leaves our infrastructure. What is sent is redacted (secrets, tokens, emails/phones) and capped (chat: last 10 messages × 2000 chars; summary: ≤24 000 chars of the redacted bundle). Chat input never includes logs or customer data; the summarizer receives only the redacted report bundle (description, route, browser events, server trace). Errors log only the failure class and HTTP status, never the key, headers or payload. Summarizer: 20 s timeout, 1 retry on network/5xx/429; chat: no retry.
- **GitHub.** Create a fine-grained token limited to the one repository in `GITHUB_ISSUES_REPO` with Issues read and write. Set `GITHUB_ISSUES_TOKEN` and redeploy. Reports shown as `Chờ cấu hình GitHub` are created by the sweeper within about 5 minutes.
- **GitHub App mode (preferred).** When all four `GITHUB_APP_ID`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_INSTALLATION_ID` and `GITHUB_APP_PRIVATE_KEY_BASE64` are set and valid, the worker signs an RS256 JWT with the App key, exchanges it for an installation token (one repository, `issues: write`), caches it in memory and refreshes it about 5 minutes before its 1 h expiry. Issues and comments are then authored by the App (`dtsolar-support[bot]`). The App needs Issues read and write and must be installed on `GITHUB_ISSUES_REPO`. Empty strings count as unset.
  - **Precedence and fallback.** Valid App config wins over `GITHUB_ISSUES_TOKEN`. Without App config the PAT path is used exactly as before; with neither, reports stay `pending`.
  - **Partial or invalid App config never stops the service.** If some of the four are missing, the ids are not numeric, or the key is not a base64 RSA private key, the worker logs one startup warning that names only the variables and the reason (never values), then falls back to the PAT if set, else to `pending`. The worker also logs the active mode once at startup: `GitHub auth mode: app|pat|none`.
  - **Switching PAT → App** changes the credential fingerprint, so `failed` reports that were stored with a PAT fingerprint are re-enqueued by the sweeper (the existing "credential changed → retry" behaviour); rows without a fingerprint are untouched. A report whose create response was lost under the PAT may be duplicated once after the switch, because the duplicate search now looks for the App author.
  - **Key rotation.** Generate a new private key in the App settings, update `GITHUB_APP_PRIVATE_KEY_BASE64` in Dokploy, redeploy, then delete the old key in GitHub. The cached token stays valid until it expires. The credential fingerprint includes a hash of the key, so a rotation changes it: reports that `failed` because GitHub rejected the credential (401/403/404/410, stored with a fingerprint) are retried once after the rotation; it stays stable across the hourly installation tokens.
  - **Removing the PAT.** Once the log shows `GitHub auth mode: app` in production and a test report is created by `dtsolar-support[bot]`, `GITHUB_ISSUES_TOKEN` can be removed from Dokploy and the PAT revoked.
- **Demo org.** `SUPPORT_DEMO_REPORTS_PER_ORG_DAY=0` keeps demo-org reports stored but never pushes them to GitHub.

#### Tracing a problem (log trace)
Start from the support issue when there is one. Its "Mã theo dõi" rows are request ids (`request.id`). Its "OTel trace" rows are OTel trace ids: "(báo cáo)" and "(yêu cầu liên quan)" come from the server, "(trình duyệt, chưa xác minh)" come from the browser and are unverified. The "Tra cứu" block holds ready-made LogsQL and Jaeger queries for a time window around the report (logs can lag 10–20 s; a new trace can take up to about a minute to appear in VictoriaTraces). Without an issue, use the steps below.

1. A failed request shows `Mã theo dõi: <requestId>` (with a copy button) in the toast, table, or upload error. The same id is in the `traceId` field of an error body; it is the request id, not the OTel trace id.
2. Every API response carries `X-Request-Id: <requestId>`. A client-supplied `X-Request-Id` is kept only if it matches the safe id shape; otherwise the server generates one. `X-Session-Id` is a per-tab label that groups one browsing session. It is never an auth credential.
3. As an OWNER, query the persisted logs (`logs:read`, organization from the JWT):
   ```
   curl -H "Authorization: Bearer $ACCESS_TOKEN" "https://<host>/api/v1/logs?traceId=<traceId>"
   curl -H "Authorization: Bearer $ACCESS_TOKEN" "https://<host>/api/v1/logs/trace/<traceId>"
   ```
   `GET /logs` returns `{items, nextCursor}`, newest first. Filters: `traceId`, `sessionId`, `userId`, `level`, `from`/`to` (ISO instants), `q` (max 100 chars, needs `from`), `limit` (default 50, max 200) and `cursor`. With no `from`/`to` it covers the last 24 hours; the range is at most 14 days. `GET /logs/trace/:traceId` returns the entries for one trace as an array.
4. Pre-auth rows show fewer fields (no context, user, stack or fields).
5. With observability enabled (below), find the request in VictoriaLogs and follow it:
   - `request.id:"<requestId>"` returns the api (and web, for `/api` calls) lines of that request, each with its `traceId` (32 lowercase hex) and `spanId`.
   - `traceId:<traceId>` returns the api, worker and web lines of the whole trace.
   - `/select/jaeger/api/traces/<traceId>?start=<µs>&end=<µs>` on VictoriaTraces returns its spans.
   The two ids differ on purpose: `request.id` is the user-facing "Mã theo dõi"; `traceId` is the trace id in VictoriaTraces.
6. Socket.io: socket lines carry `socketId` under `fields`. `fields.socketId:"<socketId>"` lists the connect, event and disconnect lines of one connection; each message has its own request id.
7. Browser: a diagnostics `net` event carries `otelTraceId`, the trace id the browser sent with `traceparent`. Search it as `traceId:<otelTraceId>`; the server side exists only if the request reached the api.
8. Vendor, LLM and GitHub failures: `context:Outbound` lines carry `fields.errorClass` and the target and status of each attempt. Open the trace by its `traceId`.

Pending or failed support reports keep the trace id; the reporter's own session trace is attached when `SUPPORT_TRACE_WINDOW_MIN` allows.

#### Privacy note (read before enabling bug reports)
- **Redaction.** Logs, reports and chat are redacted before they are stored or sent: passwords, tokens, cookies, `Authorization` headers, bearer/JWT values and URL credentials are replaced with `[REDACTED]`. Reports and chat also mask e-mail local parts and Vietnamese phone numbers (PII masking). Redaction is best-effort: do not rely on it to remove data you did not expect.
- **Public publishing.** A bug report is created as a **public** issue plus comments in the GitHub repository `GITHUB_ISSUES_REPO` (default `yanmad27/dtsolar`). It contains the description, route, redacted session log and redacted server trace. Anyone can read it. Do not report sensitive customer data.
- **User control.** The reporter sees a preview of the diagnostic data before sending and can untick **"Đính kèm dữ liệu chẩn đoán"** (`includeDiagnostics=false`). The server then stores no client events and no server trace for that report.
- **Retention.** `app_logs` is purged after `LOG_RETENTION_DAYS` (default 14). Report data (`SUPPORT_REPORT_RETENTION_DAYS`, default 180) is cleared by the same daily job for finished reports (metadata and GitHub link are kept); once a GitHub issue is created, its content stays in GitHub until someone closes or deletes it there.

### Observability locally (#302, optional)
Off by default. VictoriaLogs and VictoriaTraces run under the compose profile `observability`, so `npm run db:up` does not start them.
```
npm run obs:up                      # victoria-logs :9428, victoria-traces :10428 (127.0.0.1 only; VICTORIALOGS_PORT / VICTORIATRACES_PORT override)
OBSERVABILITY_ENABLED=true npm run dev    # api and worker read the root .env; the web server reads only apps/web/.env* (Next), so export the web variables in the shell or put them in apps/web/.env.local
npm run obs:down                    # stops the Victoria containers only; `npm run db:down` stops everything including them (volumes are kept)
```
Variables (all optional, `.env.example`):
- `OBSERVABILITY_ENABLED`: read by the api, the worker and the web server.
- `OTEL_EXPORTER_OTLP_ENDPOINT` (default `http://127.0.0.1:10428/insert/opentelemetry`, `/v1/traces` is appended) and `VICTORIALOGS_URL` (default `http://127.0.0.1:9428`): read by the api, the worker and the web server.
- `OTEL_SERVICE_NAME` (base name, default `dtsolar`): the process role is appended, so the services are `dtsolar-api`, `dtsolar-worker` and `dtsolar-web`.
- `OTEL_EXPORT_TIMEOUT_MS` (2000) and `OTEL_QUEUE_MAX` (2048): read by the api, the worker and the web server.
- `OTEL_TRACE_SCHEDULED_JOBS` (api and worker; default on): `false` turns off the root span of scheduled jobs.
- `APP_VERSION` (default `unknown`): the span resource `service.version`; `NODE_ENV` gives `deployment.environment`.

Local dev note: `API_ORIGIN` (the `/api` rewrite target in `apps/web/next.config.mjs`) is baked in at `next build`; set it before building, or `/api` proxies to the default `:3001`.

Unreachable endpoints never block or crash the app: data is dropped, and a throttled stderr warning reports it (api, worker and web).

Find a request after e.g. creating a site (logs appear in ~10–20 s; a new trace can take up to about a minute before VictoriaTraces returns it):
```
curl -s http://127.0.0.1:9428/select/logsql/query --data-urlencode 'query=request.id:"<X-Request-Id>"'    # logs: traceId, spanId, organizationId, userId
curl -s http://127.0.0.1:9428/select/logsql/query --data-urlencode 'query=traceId:<traceId>'             # api + worker logs of the same trace
curl -s "http://127.0.0.1:10428/select/jaeger/api/traces/<traceId>?start=<µs>&end=<µs>"                  # spans (Jaeger API; UIs: http://127.0.0.1:9428/select/vmui, http://127.0.0.1:10428/select/vmui)
```
Spans carry `request.id`, `organization.id`, `user.id`, and the resource attributes `service.name` (`dtsolar-api`, `dtsolar-worker`, `dtsolar-web`), `service.version` (`APP_VERSION`) and `deployment.environment` (`NODE_ENV`). Details and limits: `docs/stack.md` "Observability (#302)".

### Observability in production (#388)
`docker-compose.dokploy.yml` runs `victoria-logs` (`victoriametrics/victoria-logs:v1.56.0`) and `victoria-traces` (`victoriametrics/victoria-traces:v0.13.0`) next to api, worker and web, and all three export to them (services `dtsolar-api`, `dtsolar-worker`, `dtsolar-web`). The defaults are non-secret compose values, so no Dokploy env edit is needed: `OBSERVABILITY_ENABLED=true`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://victoria-traces:10428/insert/opentelemetry`, `VICTORIALOGS_URL=http://victoria-logs:9428`. The web service gets the same `OBSERVABILITY_ENABLED`, `OTEL_EXPORTER_OTLP_ENDPOINT` and `VICTORIALOGS_URL` values; its other `OTEL_*` settings use the code defaults. `OTEL_TRACE_SCHEDULED_JOBS` is not set in compose, so scheduled-job spans are on in production.
- **Exposure:** private compose network only. No `ports`, no Traefik labels/domain, not on the Dokploy network, so nothing is reachable from the internet and there is no auth to bypass. Operators go through the Dokploy host (below).
- **Data:** named volumes `victoria_logs_data` (`/vlogs`) and `victoria_traces_data` (`/vtraces`), separate from Postgres/Redis/storage. Logs carry the same redacted `AppLogger` records as `app_logs` (see "Data kept out of telemetry" in `docs/stack.md`).
- **Retention and disk:** `-retentionPeriod=14d` and `-retention.maxDiskSpaceUsageBytes=5GiB` on each service (older daily partitions are dropped first), so at most about 10 GiB in total.
- **Failure mode:** api and worker have no `depends_on` on Victoria. If Victoria is down or slow, exports time out (`OTEL_EXPORT_TIMEOUT_MS`) and data is dropped; startup and requests are not affected. Telemetry is lost for the gap.
- **Health:** each container runs the image's own `-healthcheck` (the images have no shell or wget); `docker ps` on the host shows `healthy`.
- **Query via SSH** (the network name `<appName>_default` assumes Dokploy "Isolated Deployment" is off; replace `<user>`, `<dokploy-host>`; the network is `<appName>_default`, the container names come from `docker ps --filter name=victoria`):
```
ssh <user>@<dokploy-host>
docker run --rm --network <appName>_default curlimages/curl:8.24.0 -s http://victoria-logs:9428/select/logsql/query --data-urlencode 'query=request.id:"<X-Request-Id>"'
docker run --rm --network <appName>_default curlimages/curl:8.24.0 -s http://victoria-logs:9428/select/logsql/query --data-urlencode 'query=traceId:<traceId>'
docker run --rm --network <appName>_default curlimages/curl:8.24.0 -s "http://victoria-traces:10428/select/jaeger/api/traces/<traceId>?start=<µs>&end=<µs>"
```
  For the web UIs, tunnel to the container IP: `docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' <victoria-logs container>` on the host, then `ssh -L 9428:<ip>:9428 <user>@<dokploy-host>` and open `http://127.0.0.1:9428/select/vmui` (traces: port 10428). The IP changes when the container is recreated.
- **Turn off:** set `OBSERVABILITY_ENABLED=false` in the Dokploy env and redeploy (api and worker stop exporting; the Victoria containers and volumes stay until removed from the compose file).

### Existing production deployment: pinned names
Production keeps its original physical DB name, DB user, queue prefix and compose `appName`/volumes. They are pinned through the Dokploy env keys `DB_NAME`, `DB_USER` and `QUEUE_PREFIX`, so the repo defaults above do not repoint it. **Never change the compose `appName`** (it names the volumes). The pinned values live only in the Dokploy env, not in this repo.

### Legacy host redirect
`REDIRECT_FROM_HOSTS` (comma-separated legacy hostnames, exact match, port ignored) and `CANONICAL_ORIGIN` (production: `CANONICAL_ORIGIN=https://energy-ai.dtsolar.vn`, `REDIRECT_FROM_HOSTS=dtsolar.rsrm.dev,helio-hub.rsrm.dev`). When both are set, the `web` Next.js middleware (`apps/web/src/middleware.ts`) answers **page** requests whose `x-forwarded-host` (else `Host`) is a legacy host with a redirect to `CANONICAL_ORIGIN` + path + query, trailing slash kept: `301` for GET/HEAD, `308` for other methods. It does nothing when the canonical host equals the request host or is itself listed (loop guard). `/api` and `/socket.io` are deliberately excluded from the middleware: a matched route makes Next buffer request bodies (capped at 10MB by default; `next.config.mjs` raises the cap to 60 MiB), which would truncate large uploads through the `/api` rewrite. So the old host redirects pages while its API and websocket stay usable (proxied as before) until the old host is retired. Read at runtime (`next start`), so changing the values needs a restart, not a rebuild. Users on the old host must log in again on the new one (the refresh cookie is host-only).

### Env variables added later and Dokploy API updates
`LLM_BASE_URL`, `LLM_API_KEY` and `GITHUB_ISSUES_TOKEN` will be added to the env later. The owner may add variables in the Dokploy UI at any time, so any update of the env through the Dokploy API must read the current env, change only the intended keys and write the whole thing back (read-modify-write); never send a freshly built env.

## Dokploy setup and operations (production)
- **Instance:** https://apps.rsrm.dev. Project `dtsolar`, environment `production`, one Compose service `dtsolar` (source GitHub `yanmad27/dtsolar`, branch `main`, compose file `docker-compose.dokploy.yml`). `autoDeploy` is on: every merge to `main` rebuilds and recreates the containers.
- **Domains** (compose → Domains tab), all → service `web`, port `3000`, HTTPS, Let's Encrypt:
  - `energy-ai.dtsolar.vn` (canonical)
  - `dtsolar.rsrm.dev`, `helio-hub.rsrm.dev` (legacy; pages answer 301 to the canonical host, `/api` and `/socket.io` keep working)
- **DNS:** `energy-ai.dtsolar.vn` is an A record to the Dokploy host, managed outside this repo. The `rsrm.dev` hosts are Cloudflare-proxied.
- **Front layer (router):** an L4 SNI-passthrough nginx router, outside Dokploy and operated outside this repo (GitHub repo `vangtatmining/domain-router`), sits in front of Traefik. `nginx.conf.template` has two `map` blocks (:443 by SNI, :80 by Host); unknown names are dropped, so a new domain needs an exact entry routed to the Dokploy backend (`energy-ai.dtsolar.vn` was added in commit `45ed6b8`). Port 80 must pass `/.well-known/acme-challenge/` so Let's Encrypt (HTTP-01 via Traefik) can issue. Apply a change on the router box: `git pull`, then `docker compose up -d --force-recreate router`. A plain reload does not pick it up (the single-file bind mount keeps the old inode), and the recreate briefly drops every site behind the router.
- **Order for a new domain:** router entry (applied) → Dokploy domain → confirm a valid Let's Encrypt cert on the new host → only then switch `CANONICAL_ORIGIN` / `REDIRECT_FROM_HOSTS` and redeploy.
- **Known limit:** Traefik's ACME email is the placeholder `test@localhost.com`, so there are no certificate-expiry notices.
- **Env** (compose → Environment tab):
  - `CANONICAL_ORIGIN=https://energy-ai.dtsolar.vn`
  - `REDIRECT_FROM_HOSTS=dtsolar.rsrm.dev,helio-hub.rsrm.dev`
  - `CORS_ORIGIN=https://energy-ai.dtsolar.vn,https://dtsolar.rsrm.dev,https://helio-hub.rsrm.dev`
  - Secrets, set only in Dokploy (names only here): `JWT_SECRET`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `GITHUB_ISSUES_TOKEN`, `GITHUB_APP_PRIVATE_KEY_BASE64`, `LLM_API_KEY`, `INTEGRATIONS_ENCRYPTION_KEY`, and the other secret keys listed under Environment above.
- Env and domain changes take effect only after **Redeploy** (UI button, or API `compose.redeploy`). If the first clone failed, `compose.redeploy` fails with "Compose file not found": use `compose.deploy` instead.
- Legacy hosts must stay in `CORS_ORIGIN` while their `/api` and `/socket.io` are used. Retire a host from `REDIRECT_FROM_HOSTS`, `CORS_ORIGIN` and Dokploy Domains together.

### Dokploy API / MCP from a developer machine
Default: a repo-local gitignored `.env.dokploy.local` (covered by the `.gitignore` rule `.env*`); an out-of-repo file such as `~/.config/dtsolar-deploy/dokploy.env` is equally valid. Replace the placeholders locally; generate the key in Dokploy → Settings → Profile (API keys). Never commit a real key.
```
DOKPLOY_URL=https://apps.rsrm.dev
DOKPLOY_API_KEY=<your key>
```
Load it and call the REST API (`$DOKPLOY_URL/api/<router>.<procedure>`, header `x-api-key`):
```
set -a; source .env.dokploy.local; set +a
curl -s -H "x-api-key: $DOKPLOY_API_KEY" "$DOKPLOY_URL/api/project.all"
curl -s -H "x-api-key: $DOKPLOY_API_KEY" "$DOKPLOY_URL/api/compose.one?composeId=<composeId>"
curl -s -X POST -H "x-api-key: $DOKPLOY_API_KEY" -H 'content-type: application/json' \
  -d '{"composeId":"<composeId>"}' "$DOKPLOY_URL/api/compose.redeploy"
```
MCP server (`@dokploy/mcp`): put this in a gitignored local file or a user-scope MCP config, not in a tracked `.mcp.json` (this repo does not ignore `.mcp.json`):
```
{"type":"stdio","command":"npx","args":["-y","@dokploy/mcp"],
 "env":{"DOKPLOY_URL":"https://apps.rsrm.dev","DOKPLOY_API_KEY":"<your key>"}}
```
When editing env through the API, follow the read-modify-write rule above.

### Redeploy and verification checklist
0. The router entry for the host is added and applied (see Front layer); without it certificates cannot issue. For a new domain, confirm a valid Let's Encrypt cert before switching the canonical env.
1. Redeploy (UI, `compose.redeploy`, or `compose.deploy` after a failed first clone); wait for the deployment status `done`.
2. Health: `curl -s https://energy-ai.dtsolar.vn/api/v1/health` → DB, Redis, realtime OK.
3. Login on the canonical host works (demo org, then a new session refreshes).
4. socket.io: `curl -s "https://energy-ai.dtsolar.vn/socket.io/?EIO=4&transport=polling"` returns an `0{...}` handshake; live ticket moves still update in the UI.
5. Legacy redirect: `curl -sI https://dtsolar.rsrm.dev/login` and the same for `helio-hub.rsrm.dev` → `301` with `location: https://energy-ai.dtsolar.vn/login`; `/api/v1/health` on the legacy hosts still answers 200.

## Demo reset

The public demo is consumable (for example, completing a ticket linked to a seeded alert resolves that alert for good). The operator can restore the demo orgs (`organizations.is_demo = 1`: DTSOLAR, DEMO2) to their seeded state without recreating the stack. The migrate step runs `migrations → demo reset → seed`. To re-run only the seeded alert → AI analysis → ticket flow, an OWNER/MANAGER can use Settings → "Công cụ demo" → "Đặt lại kịch bản demo" (`POST /api/v1/demo/scenario/reset`, reopens the alert, deletes nothing) instead of an operator reset.

**Before you reset**: take a backup (see `docs/backup.md`). A reset **logs out demo users** (their sessions are deleted) and **changes demo IDs** (rows are deleted and re-created), so open demo links and tokens stop working.

**Reset**
1. In the Dokploy env set `DEMO_RESET_TOKEN` to a **new** random value: `openssl rand -hex 16`.
2. Deploy.
3. Open the `migrate` log and check its exit status. Success logs `Demo reset done: orgs DTSOLAR, DEMO2 (rows deleted N, files removed M), re-seeded`. If `migrate` fails, on a redeploy the **old `api` and `worker` normally keep running** on the previous release (they are not stopped); read the migrate log for the reason, fix it and redeploy.
4. **Clear `DEMO_RESET_TOKEN`** from the Dokploy env (applies on the next deploy).

**If it stops half-way.** The deletes and the token record commit together (`demo_resets.status = committed`, with the list of files to remove). If the process dies or the re-seed fails afterwards, migrate fails with `reset committed; redeploy to finish (resumes automatically)`. **Do not change the token until the SQL check below shows `done`.** Redeploy with the **same** token: it logs `… but not finished, resuming file cleanup and seed`, finishes the file cleanup and the seed without deleting rows again, and marks the row `done`. A resume finishes the seed even if `SEED_DEMO=false` is set. Removing a file is best-effort (logged as `could not remove file …` and skipped); it never fails the deploy.

**Why a forgotten value is harmless.** Each token is stored as a sha256 in `demo_resets`. Once `done`, a deploy with the same value logs `DEMO_RESET_TOKEN already consumed at <time>, skipped` and changes nothing, so auto-deploy on later pushes to `main` never repeats a reset. The next reset needs a different value. An empty or unset value logs `DEMO_RESET_TOKEN not set, demo reset skipped`.

**Verify it is off.**
- The Dokploy env has no `DEMO_RESET_TOKEN`, or the latest `migrate` log shows exactly `DEMO_RESET_TOKEN not set, demo reset skipped` or `DEMO_RESET_TOKEN already consumed at …, skipped` (never `Demo reset done` or `resuming`).
- `SELECT consumed_at, status, orgs FROM demo_resets ORDER BY id DESC LIMIT 3;` shows only `done` rows.

**Schema note.** The `demo_resets` migration was edited in place before merge: a local DB that applied an earlier draft needs `docker compose down -v` (or dropping `demo_resets` and its `migrations` row).

**Restoring an older DB backup.** A backup taken before a reset does not contain its ledger row, so a `DEMO_RESET_TOKEN` still set in the env would reset again on the next deploy. **Clear `DEMO_RESET_TOKEN` before restoring.**

**Scope (what it touches).** Only rows whose `organization_id` belongs to an `is_demo = 1` org, across every table that has an `organization_id` column (discovered from the live schema, so new tables are included), deleted in foreign-key order in one transaction; then those orgs' own files under `STORAGE_ROOT` (only paths of their `files` rows, never through symlinks or `..`); then the normal seed. Only one reset runs at a time (a PostgreSQL session advisory lock, key `DEMO_RESET_LOCK_KEY`, around the whole run; a second run waits, then skips or resumes). It locks only the demo `organizations` rows and the demo-owned rows of tables other tables reference, so other tenants can keep signing up during a reset. It refuses before deleting anything (migrate fails, token not consumed) when no `is_demo = 1` org exists, when a non-demo row references a demo row through a foreign key, when a table without `organization_id` cascades or nulls from a tenant table, or when `SEED_DEMO=false` is set for a new reset. Non-demo tenants (real company signups), their files, global tables and the `organizations` rows are never touched; nothing is dropped or truncated. Local run: `DEMO_RESET_TOKEN=$(openssl rand -hex 16) npm run demo:reset -w @dt/api`.

## TRUST_PROXY and Cloudflare
The real path is Cloudflare → Traefik → web (Next rewrite proxy) → api, i.e. up to 3 trusted hops, so `TRUST_PROXY=3` would give the real client IP **only if Cloudflare is the only way in** (otherwise a client can spoof `X-Forwarded-For`). The value stays env-driven; the compose default `2` is conservative. Phase 2 sets the final value after reading the actual `X-Forwarded-For` chain on the live site and checking whether the origin is reachable bypassing Cloudflare; if not provable it keeps `2` and records that. The effect is only the per-IP auth throttle key. Note the front nginx hop on the Dokploy host adds to this chain; the live `X-Forwarded-For` chain through it is unverified (no `TRUST_PROXY` change made).

## Redeploys
Auto-deploy from the `main` branch (Dokploy webhook/GitHub). Images are rebuilt from the repo; data lives in the named volumes and survives redeploys.

## Local smoke test
The test env file needs `POSTGRES_PASSWORD` (plus `REDIS_PASSWORD`, `JWT_SECRET`, `CORS_ORIGIN`); without it compose refuses to start.
```
docker compose -p dtsolar-deploytest -f docker-compose.dokploy.yml -f <override publishing web/api ports> --env-file <test env> up -d --build --wait
docker compose -p dtsolar-deploytest -f docker-compose.dokploy.yml --env-file <test env> down -v
```

# Status — MVP delivery handoff

Updated: 2026-12-16. Audience: someone new who must run, demo, redeploy and own the product.

## DTSOLAR production data (2026-12-18)

What is real and what is simulated in the DTSOLAR org on production:

- **Real: 8 SolaX plants (sites 159–166, customers SOLAX-01..08).** All 8 plants of the SolaX installer account are live sites, each with its own native SolaX connection (`client_credentials`, region EU, one shared developer app). Name, capacity, address and GPS come from SolaX. Lifecycle stage, status and customer type are app defaults and are marked "ước tính" in notes. Province is empty (SolaX addresses carry none). Plants reporting 0 kWp are stored as 0. Owner SolaX login names are never stored. Customer and site names are the SolaX plant names. To coarsen location later (e.g. province only), change address/lat/lon on those 8 sites; nothing else depends on them.
- **Simulated, kept: the Long An 1 north-star demo set** (customer KH-0009, site `long-an-1`, labelled "mô phỏng") with alert `alert-la1-output-drop`, its AI analysis and tickets. This is the demo-flow anchor.
- **Everything else mock was removed on 2026-12-18** by a reviewed operator script, after a backup (private, outside the repo). Mock customers, sites, devices, alerts and tickets were soft-deleted with `deleted_at = created_at`, so they stay out of every demo-clock window; simulator rows and the 4 authored org dashboard/customers summary rows were hard-deleted. Result: 9 live sites and 9 live customers. Other orgs were untouched.
- **Staying that way:** deleted data does not come back on deploy, seed or demo-reset: the seed skips soft-deleted rows, `organizations.demo_profile = 'minimal'` limits seed/reset to the north-star set, and #417 stops the seed recreating the 4 org summary rows. Details and operator SQL: docs/integrations/implementation.md. Caveat: the customer bin (restore) can still revive a deleted mock customer, without its sites.
- **OAuth is NOT needed for this account.** SolaX refuses OAuth for this installer account ("User type is restricted"), and `client_credentials` already reaches all 8 plants, matching SolaX Cloud. The OAuth callback/authorize code stays but is OFF (`solax_oauth_enabled = false`); do not treat OAuth as required or pending for DTSOLAR.
- **Shared app token (#412):** connections on one developer app share one cached app token, so they do not invalidate each other and stay within SolaX rate limits.
- **Org flags:** `max_real_connections` (#413; raised 1 → 8 for DTSOLAR by the operator before creating the connections) and `demo_profile = 'minimal'` (#413, #417).
- **Demo clock (#416):** live vendor sites, and the customers that own them, count on Dashboard, the Customers KPI and Reports impact (sitesManaged, platformsReplaced) in the current window even though they were created after the org's demo clock. Explicit past windows keep the demo clock; deltas, "new in 7 days" and open incidents still follow it.
- **Limits:** staff time and cost saved remain "mô phỏng" estimates. "Nền tảng thay thế" counts distinct vendors of real sites, so it is 1 (SolaX). Vendor alarms and historical backfill are not implemented ([#248](https://github.com/yanmad27/dtsolar/issues/248)).
- Verified on production: dashboard shows 9 customers, 9 sites and 5,25 MWp, status donut 8 hoạt động / 1 giảm hiệu suất; Reports shows Công trình quản lý 8 (+1 mô phỏng) and Nền tảng thay thế 1.
- Connections verified 18/12/2026 (~09:00 UTC): all 8 SolaX connections connected, polled every 5 min, no manual sync needed. 7 of 8 plants had data for today; Hồng Hoa (site 164) shows "Dữ liệu chưa có hoặc đã cũ" because SolaX itself has no data for that plant since 10/11/2026 (it polls fine; plant offline or idle on the SolaX side). Hồng Hoa and anh ngoc report 0 kWp capacity in SolaX and are stored as 0.
- Known limit (demo flow): a ticket created from the alert ("Tạo phiếu bảo trì") gets no technician, and moving it to Đang xử lý needs one. Assign it first via the kanban card ⋮ menu "Đổi người phụ trách"; the ticket side panel has no assign control. The alert slug `alert-la1-output-drop` is not shown in the UI: the alert is the 20/01 09:24 "Cao" alert on Long An 1.

## Current handoff (2026-12-14)

Start with the root [README](../README.md). Earlier sections below are the historical MVP handoff; this section records subsequent changes.

### PostgreSQL migration freeze (#304, 16/12/2026; lifted)

- **What happened (historical):** the stack moved from MySQL 8 to PostgreSQL + TimescaleDB. The work landed on integration branch `issue-304-postgres`. Merged to `main` in #326 and production cut over to PostgreSQL on 16/12/2026; rollback onto the untouched `mysql_data` volume stays possible (see [deploy](deploy.md)). Plan and sub-PR list: [#304](https://github.com/yanmad27/dtsolar/issues/304).
- **Soft-freeze file areas on `main` (historical, lifted):** entities, migrations, raw SQL (`.query(`), seeds, `ci.yml`, compose and `.env.example`, `docs/{deploy,stack,backup,api-contract}.md`, `CLAUDE.md`, and MySQL-specific tests. Web-only, Redis-only and pure-service changes proceed.
- **Hotfix-migration rule (historical):** schema hotfixes during the hard freeze go on `main` only if production is down. Otherwise they wait. A hotfix that goes ahead is a MySQL migration on `main` and a mirrored change to the PG baseline on the integration branch, synced before the final merge.
- **Freeze lifted:** the PG cutover is done and the `blocked:pg-freeze` label is removed; #14, #15, #21 and #22 are back in the normal queue. #41 and #18 are redone on PG (#105 is done, #345); #12 final acceptance on PG at 67ef435 is PASS 8 · PARTIAL 0 · FAIL 0 (`docs/design/proof/e2e/REPORT.md`; new defects #358–#360, none blocking).
- **Demo clock decided (#22):** DTSOLAR stays on its frozen `demo_now` (20/01/2025 12:45 VN), documented as a fixed constant in `docs/api-contract.md` Known limits ("Demo clock"); demo data never ages and real orgs use the wall clock. An audit found every demo "recent N days" window already on the org clock; the one wall-clock leftover (date control in the site monitoring error fallback) now uses `useOrgNow()`.
- **Obsolete:** #19 (tinyint noise). It closes with #304.
- **Unlinked file download (#99):** `GET /files/:id/download` of a file without `entityId` is allowed only to its uploader or a `users:write` holder (OWNER); others get 404. Linked files unchanged.

### End-to-end logging and tracing (#390–#394, #400)
- **What an operator can do:** start from a support issue's "Tra cứu" block (ready LogsQL and Jaeger queries), or from a "Mã theo dõi" (`request.id`) → `traceId` → spans; socket lines by `socketId`; browser `otelTraceId`. Scheduled jobs, outbound vendor/LLM/GitHub calls, socket.io and the Next server are traced. Procedure: [deploy](deploy.md) "Tracing a problem"; design: [stack](stack.md) "Observability (#302)".
- **Shipped as:** #390 root span for scheduled jobs (PR #395); #391 outbound tracing (PR #399); #392 socket context, exception spans, resource attributes, span sanitizer, drop warning (PR #397); #393 web tracing (PR #396); #394 OTel ids in support reports and `app_logs` (PR #398); #400 these docs.
- **Finding for a separate issue (pre-existing, not from this work):** a ticket created from the alert page has no assignee, so moving it fails with "Cần phân công kỹ thuật viên…". Demo-flow behaviour, not caused by these PRs.
- **Merge and deploy:** #397 and #398 are stacked on #395's branch. The migration `OtelTraceId1798200000000` (adds `otel_trace_id` to `app_logs` and `support_reports`) must run on deploy; existing rows stay null. `.env.example` gets `OTEL_TRACE_SCHEDULED_JOBS` with #390; the docs describe it before that PR merges.
- **Known limits, by PR (not yet product-accepted):**
  - #390: the always-on `job <name>#<id> started` line adds one `app_logs` row per job.
  - #391: span and `durationMs` stop at response headers, so body-read failures do not show on the span; the static-template rule is a convention, not enforced by types; the GitHub path mapper masks only known path shapes; `log-sink.ts` is deliberately not traced (avoids a feedback loop).
  - #392: spans dropped by a full span queue are not counted by the drop warning (only failed exports are); handshake auth-failure warnings are unthrottled (bounded by the sink queue); exception events land on the Express handler span, not on the http server span; no live socket.io client and no real OTLP backend were tested in that PR.
  - #393: no browser span export (pending a product decision); Next's own stderr `Failed to proxy …?query` line prints the query to container logs only, not to VictoriaLogs; the shutdown flush is best-effort (`beforeExit` rarely fires on a long-lived server); its `otelTraceId` snapshot test is still `it.todo`; `onEnding` is experimental in sdk-trace 3.2.0.
  - #394: an inbound `traceparent` lets a client choose its own request's trace id (pollutes only that trace; accepted); client net-event ids are unverified and labelled as such; LogsQL and Jaeger syntax is not verified against a live VictoriaLogs/VictoriaTraces; chat → report linkage is out of scope; the issue-creation job may run in another trace if the sweeper retries it; reports and rows created before the migration have no OTel ids (request-id queries only).

### Observability (#302)
- Optional VictoriaLogs + VictoriaTraces for local debugging: `npm run obs:up`, then `OBSERVABILITY_ENABLED=true`. Off by default locally. Production (#388): `victoria-logs`/`victoria-traces` run in `docker-compose.dokploy.yml` (private network, 14d + 5GiB cap each), on by default for api, worker and web; query via SSH, see [deploy](deploy.md) "Observability in production". See [deploy](deploy.md) "Observability locally" and [stack](stack.md) "Observability (#302)".
- Known limits of #388 (accepted by the product owner): (a) VictoriaLogs/VictoriaTraces have no auth; isolation relies on the private compose network, where api, worker, web and migrate can reach them. (b) Emails and phone numbers are not redacted in log messages (`redactValue` runs without `pii`) and are kept for 14 days. (c) Dropped telemetry is surfaced only as a throttled stderr warning (#392), not in VictoriaLogs, so a Victoria outage still shows mainly as gaps in the data.
- `request.id` (= "Mã theo dõi") is a span/log attribute; OTel trace ids are separate and stored in `otel_trace_id` on support rows (#394). Known gaps: socket.io handlers and the Next server are now traced (#392, #393); the remaining gap is browser span export (pending a product decision).

### socket.io across instances (#17)
- `AppIoAdapter` uses `@socket.io/redis-adapter` (key `<QUEUE_PREFIX>:socket.io`, pub/sub clients on the existing Redis config). An emit made inside one API instance (e.g. tickets) now reaches sockets on every instance. The worker→API relay (`RealtimeRelay`) runs on every instance, so it now emits `server.local` to avoid N-fold duplicates.
- Redis down: the API still boots; local sockets keep receiving events; cross-instance delivery resumes on reconnect (events during the outage are not replayed). Same for worker events (already best-effort).
- **Sticky sessions are required for more than one API instance**: the web client uses socket.io defaults (HTTP long-polling first, then upgrade), so every polling request of one session must hit the same instance. In production Traefik reaches only `web:3000`; the `/socket.io` hop to `api:3001` goes through Next's rewrite, so stickiness must be added at that web→api hop (not by a Traefik cookie on the api service), or the web client must use the websocket transport only (a separate core-web change, `apps/web/src/core`). A single api container needs nothing. Not applied here (compose/deploy docs frozen for the PostgreSQL migration).

### Impact metrics /reports (16/12/2026)

- **Shipped (#11):** `GET /api/v1/reports/impact` (`reports:read`, granted to OWNER/MANAGER/VIEWER) and the `/reports` page with "mô phỏng" chips, a "Cách tính" card, the survey table, and an empty state.
- **Data caveat:** the seeded DTSOLAR demo has only simulated sites, so measured "Công trình quản lý" reads 0 and simulated reads 158.
- **Placeholders:** estimate constants (0,1 giờ/site/day, 0,5 giờ/incident, 80.000 ₫/giờ) are not validated business numbers.
- **Survey:** the numbers are mock rows in `impact_survey_items`; replace them with SQL UPDATE as documented in [api-contract](api-contract.md) "Impact metrics".
- **Proof:** `docs/design/proof/reports-dtsolar.png` and `docs/design/proof/reports-new-org.png`.

### Quick lifecycle updates (16/12/2026)

- **Goal:** staff found manual lifecycle tracking too slow. Progress now takes very few actions.
- **PRs:**
  - #275 suggestions/reminders API (`GET /api/v1/journey/suggestions`)
  - #279 web "Cần cập nhật" on the dashboard, customer list badge, customer page and site hub
  - #282 one-click "Chuyển sang <next stage>" with inline confirm, plus an inline "Hoạt động" row
  - #273 stage change with an optional `activity` in the same transaction, plus bulk `POST /api/v1/customers/:id/stage-transitions`
  - #288 "Ghi vào nhật ký hoạt động" option (default on) and bulk selection on the customer page
  - #285 monitoring PR delta computed from displayed rounded values. The seed-endpoints e2e had been id-dependent, because simulated telemetry is hashed from site ids.
- **Click savings** (after = measured with Playwright, before = derived from the old UI):
  - advance a stage 4→2
  - advance + log 7→2
  - log an activity on the hub ~5→1 (2 with another type)
  - act on a suggestion ~5→1
  - bulk N sites with log 4N+→N+1
- **Rules:**
  - Suggestions are derived on request with no new tables and never change data without a click.
  - Stage rules are forward-only and skip drafts: lắp đặt + fresh data → vận hành (simulated data marked "mô phỏng"); vận hành + open ticket → bảo trì; the activity types khảo sát/gửi báo giá/ký hợp đồng → the matching stage.
  - Reminders: stuck = more than 30 days in a pre-operation stage; no activity = more than 14 days for a customer with a pre-operation site. These are constants in `@dt/shared` `features/journey-suggestions.ts`, computed with the org clock (frozen demo clock for demo orgs; vendor freshness uses the wall clock).
  - Stage changes keep requiring `sites:stage_write`. Logging needs `customers:activity_write`; without it the option is hidden.
- **Production verification (16/12/2026, https://energy-ai.dtsolar.vn):** health ok, the new UI is live, and the demo flow passes (landing, login, dashboard, customers, projects/add, Long An 1 monitoring Ngày/Tháng/Năm, the alert-la1 AI analysis at 86 %, maintenance kanban). No console errors or 5xx.
  - Screenshots: [dashboard card](design/proof/journey-quick/prod-dashboard-card.png) · [customers badge](design/proof/journey-quick/prod-customers-badge.png) · [customer suggestions](design/proof/journey-quick/prod-customer-suggestions.png) · [hub quick-advance panel](design/proof/journey-quick/prod-hub-quick-advance-panel.png) · [hub activity card](design/proof/journey-quick/prod-hub-activity-card.png) · [KH-0009 after quick advance](design/proof/journey-quick/prod-kh0009-after-quick-advance.png) · [KH-0009 activity logged](design/proof/journey-quick/prod-kh0009-activity-logged.png) · [alert analysis](design/proof/journey-quick/prod-demo-alert-analysis.png) · [maintenance](design/proof/journey-quick/prod-demo-maintenance.png)
- **Test data left on production** (customer KH-0009 only):
  - 1 customer-level activity "TEST quick-journey 16/12/2026"
  - site CT1 (CT-KH0009-1) moved Bảo trì→Vận hành (note "TEST quick-journey 16/12/2026 (lùi tạm để kiểm tra)") and back to Bảo trì via the quick advance
  - that makes 2 stage-history rows and 2 activities, all dated 16/12/2026; the second pair has an empty note
- **Known limits / follow-ups:**
  - The floating "Bắt đầu nhanh" onboarding pill can overlap the inline panel buttons at 1280 px.
  - The quick-advance note field lacks an accessible label.
  - `energyChangePercent` uses the same unrounded-delta pattern as the PR delta did.
  - There is no snooze/dismiss for suggestions.
  - The suggestion query cost grows linearly with tenant size.
  - Bulk sends one `enteredAt` for all sites.

- PR #245 added the configurable OpenAI-compatible support chat / bug-summary provider; root-cause analysis remains rule-based.
- [PR #249](https://github.com/yanmad27/dtsolar/pull/249) merged as `1eff367` and deployed to the public demo (then https://dtsolar.rsrm.dev, now a legacy host) on 14/12/2026. CI (including migrations and API/web tests) passed. Browser verification: demo login → Settings → all seven requested brands plus Growatt; correct native/bridge modes, public-demo save disabled, no page errors/HTTP 5xx; health DB/Redis/realtime OK.
- Settings now manages vendor connections. Deye/Solis/SolaX have initial native latest-snapshot adapters; Huawei/Sungrow/LuxPower/GoodWe and existing Growatt have normalized authenticated bridge ingestion only. Per-brand bridge processes and those native adapters are not implemented. Vendor credential/hardware tests remain pending.
- Demo real-connection allowance (#286): `organizations.allow_real_connections` (DTSOLAR only, set by migration) lets the demo org hold ONE locked real connection (SolaX PoC, currently site 159; see the real-data PoC bullet); demo-reset preserves vendor-mode sites, their connection/devices/readings and customer; seed and simulator never touch vendor sites. See docs/integrations/implementation.md.
- SolaX is native, not bridge-only. Landed on main: OAuth2 callback `GET /api/v1/integrations/solax/oauth/callback` and `POST /integrations/:id/solax/authorize` ([#276](https://github.com/yanmad27/dtsolar/pull/276)); native snapshot adapter with client_credentials, config region eu|cn|in and businessType, behind the connector interface like Deye/Solis ([#280](https://github.com/yanmad27/dtsolar/pull/280)); per-org `allow_real_connections` for the DTSOLAR demo org ([#286](https://github.com/yanmad27/dtsolar/pull/286)).
- DTSOLAR real-data PoC (re-verified 2026-12-18): site 159 (named "Hệ thống SolaX X1 – dữ liệu thật", customer 10, 11,16 kWp, until 18/12/2026; now "Dì Thanh", SOLAX-01, customer 127, with name, capacity, address and GPS from SolaX; customer 10 was a mock customer and has been removed) holds one native SolaX connection (id 1; region eu, businessType 1, client_credentials), which syncs: status connected, and Monitoring shows "Dữ liệu thật · SolaX Cloud" with real values. Site 477 and its connection were dropped by the MySQL→PostgreSQL cutover (#304, 2026-12-16) under product-owner decision D13 (losing them is accepted, no copy script, MySQL backup waived); the old data only remains in the unused `mysql_data` volume and nothing was restored. D13 also dropped non-demo test orgs, their files rows/uploads (orphaned in storage_data), user-created MySQL-era records and sessions. Site 159 was recreated on 2026-12-18 through the app as the DTSOLAR admin, for the same SolaX plant as old 477. The SolaX developer app in use is active (EU); its Client Secret was rotated on 2026-12-18 and lives only in the sealed connection credentials and private deploy config. The registered redirect URL equals `SOLAX_DEFAULT_REDIRECT_URI` (env unset), so no Dokploy change is needed. Production health ok. Known limits:
  1. (Superseded 2026-12-18: OAuth is not needed for this account; see "DTSOLAR production data" above. Site 159 is now "Dì Thanh", one of 8 real SolaX sites.) The SolaX OAuth sign-in is deferred and OFF for the flagged demo org. Re-tested 2026-12-18 with the flag on: `authorize` returned the correct redirect_uri/client_id, but SolaX login refused the provided installer account with "User type is restricted. Please contact SolaX for assistance" (no consent screen, callback never reached); the flag was set back to false. No end-user plant-owner account exists. Data uses client_credentials polling, untouched.
  2. Off-switch (#295): `organizations.solax_oauth_enabled` (Postgres boolean, default false, migration-only; seed and demo-reset never set it). While false for a flagged demo org (`is_demo` + `allow_real_connections`), `POST /integrations/:id/solax/authorize` returns 409 and the callback refuses a state minted earlier with `reason=oauth_disabled` before any code exchange. Normal orgs are unaffected. This closes the old "any demo owner could bind their own SolaX account" gap.
  - Re-enable (operator, no deploy, no env change): first have (A) an end-user plant-owner SolaX account, or (B) SolaX enabling installer accounts; then run `UPDATE organizations SET solax_oauth_enabled = true WHERE code = 'DTSOLAR';` and sign in via authorize. Switch off again with `= false`. Both must come from the plant owner (DTSOLAR's customer) or SolaX support.
  3. Credential rotation or removal of the locked connection needs an admin/DB step.
  5. The SolaX banner shows a single snapshot point per sync; total energy and PR show "—".
  6. Simulated sites' monitoring pages lack the "mô phỏng" label; only the dashboard has it. This predates this work.
- Live readings are isolated from simulator data; vendor sites block simulation and simulator-only drop detection. Missing metrics stay unknown; native historical backfill and alarm ingestion remain open in [#248](https://github.com/yanmad27/dtsolar/issues/248).
- Production encryption key is configured and privately backed up. Keep it stable; no credential/key values belong in this repo. See [integration runbook](integrations/implementation.md).
- Release Please is not configured; no tags or GitHub Releases as of this handoff. Merging main auto-deploys independently of release/version automation.
- Screenshot: [integration settings on demo](design/proof/integrations-settings.png). Deployment/CI evidence: [issue comment](https://github.com/yanmad27/dtsolar/issues/248#issuecomment-7688266042).
- Customer journey UI (#260, on top of API #258/#259): `/customers/[id]` has "Hành trình khách hàng" (per-site stage strip with real dates, estimated `~` + tooltip, unknown `—`; chronological timeline with site filter, `mô phỏng` marks for demo rows, truncation note), an activity log (add/edit/delete own, attachments upload + authenticated download; `customers:activity_write`), and "Chuyển giai đoạn" on the journey site cards and the project hub (`sites:stage_write`; hub stepper uses `stageDates`). Limits: edit/delete only for activities you created (UI rule); attachments are uploaded after the activity is saved (a failed upload keeps the activity and offers retry); the stage date picker is checked client-side against the latest recorded stage date; timeline shows at most the API bounds (newest 20 alerts/tickets, 100 activities).

## 1. Delivery summary (2026-12-10)
The MVP is functional. The full demo flow and every visible control work end to end, locally and on production (section 6). App SHA: 1d97863 (main after PR #199; see `git log`). Pixel parity with the designs is not a goal: the remaining pixel differences are accepted and recorded in issue #133.

Stack and contract: `docs/stack.md`, `docs/api-contract.md`. Per-screen spec: `docs/product-spec.md`. Fixture spec: `docs/demo-fixture-spec.md`. Deploy and demo reset runbook: [`docs/deploy.md`](deploy.md). Backups: `docs/backup.md`.

What exists: auth (login, refresh with rotation, signup of a new tenant), multi-tenancy + RBAC (OWNER/MANAGER/TECHNICIAN/VIEWER), customers, sites/devices with multi-vendor connectors (simulated), telemetry with day/month/year monitoring, detection + alerts, rule-based AI root-cause analysis with evidence and confidence, tickets with kanban and realtime (socket.io), file attachments, global search, bell notifications, BullMQ worker, demo reset.

## 2. Run locally
```
npm install
cp .env.example .env
npm run db:up        # PostgreSQL 17 + TimescaleDB + Redis 7 (docker)
npm run db:migrate
npm run db:seed      # idempotent
npm run dev          # api + worker + web
```
Ports: web http://localhost:3000, api http://localhost:3001. Health: http://localhost:3001/api/v1/health. Checks: `npm run typecheck && npm run lint`, `npm test` (API e2e needs `db:up`; seed-invariant tests expect a freshly seeded DB, #170). Browser smoke: `npm run e2e` (Playwright, committed in `apps/web/e2e`, #20; not in `npm test`; see CONTRIBUTING). The `scripts/e2e/*.mjs` proof scripts remain ad hoc evidence tooling.

## 3. Demo login
Organization `DTSOLAR` (seed: `apps/api/src/database/seeds/seed.ts`), password `demo123` for all:
- `admin@dtsolar.vn` (OWNER), `manager@dtsolar.vn` (MANAGER), `tech@dtsolar.vn` (TECHNICIAN), `viewer@dtsolar.vn` (VIEWER).
- A second demo org `DEMO2` / `admin@demo2.vn`. Seeded technicians (e.g. "Đỗ Thành Nam") use the same demo password.

The credentials are public on purpose, including on production. This is an accepted risk (section 8).

## 4. Demo script
1. Landing `/` (tagline "Một nền tảng – Quản lý toàn bộ vòng đời công trình điện mặt trời") → "Đăng nhập" → `/dashboard`.
2. `/customers` → create a customer.
3. `/projects/add` → add a site: capacity, inverter brand, serial (under "Tùy chọn nâng cao" → "Thêm inverter"), vendor connector (Huawei, Growatt, Sungrow, ...).
4. Site monitoring (`/sites/<id>/monitoring`): Ngày / Tháng / Năm radios; mode and date survive reload.
5. Alert `alert-la1-output-drop` (`/alerts-analysis`, or "Phân tích nguyên nhân" on the dashboard card) → AI analysis with evidence table and "Độ tin cậy". The dashboard card ("Phân tích nguyên nhân") shows the latest existing analysis (86% "bụi bẩn" on a fresh seed). No manual detect needed on a fresh deploy.
6. Create a ticket and assign a technician → Mới tạo → Đang xử lý → Chờ khách xác nhận → Hoàn thành. A completed ticket locks: checklist disabled, notes read-only, edits return 409.
7b. Support and onboarding (#211–#234): first login shows a tour and a setup checklist (`GET /api/v1/onboarding`). The "Trợ giúp" widget answers questions (canned until `LLM_BASE_URL` and `LLM_API_KEY` are set) and sends bug reports (preview, then `POST /api/v1/support/reports`). Trace an error with the "Mã theo dõi" shown under it: `GET /api/v1/logs?traceId=…` as OWNER. Setup, env names and the privacy note are in [`docs/deploy.md`](deploy.md) ("Support chat, bug reports and persisted logs", "Tracing a problem", "Privacy note"); endpoints in `docs/api-contract.md`.
8. Extras: open `/maintenance` in a second tab/browser; the card moves between kanban columns in ≤3 s without reload. File attachments: the "Tệp đính kèm" section is collapsed by default; expand it to upload and download. A new-company signup (`/signup`) gives an empty, isolated tenant (cross-tenant reads return 404).

## 5. Production
- **URL:** https://energy-ai.dtsolar.vn, live since 2026-12-14 with a Let's Encrypt cert (canonical). Legacy hosts dtsolar.rsrm.dev and helio-hub.rsrm.dev redirect pages with 301 (path and query kept); their `/api` and `/socket.io` still work. Traefik + Let's Encrypt on the Dokploy host, behind the SNI-passthrough router described in docs/deploy.md. Known limit: Traefik's ACME email is a placeholder, so there are no certificate-expiry notices. Health: `/api/v1/health`.
- **Deployment:** Dokploy project `dtsolar`, one compose service (GitHub provider, repo `yanmad27/dtsolar`, branch `main`, compose path `./docker-compose.dokploy.yml`). One domain → `web:3000`; web proxies `/api` and `/socket.io` to `api:3001`. Services: mysql, redis, migrate (migrations + idempotent seed on every deploy), api, worker, web. Volumes `mysql_data`, `redis_data`, `storage_data`.
- **Auto-deploy (verified):** `autoDeploy=true`, trigger `push` on `main` through the GitHub App webhook. Merging #190 started a deployment 4 s later, status `done`, health ok.
- **Redeploy:** Dokploy UI → project `dtsolar` → compose service → Deploy (re-clone + build) or Redeploy (build/up from the existing checkout). API template: `curl -X POST -H "x-api-key: $DOKPLOY_API_KEY" -H 'content-type: application/json' "$DOKPLOY_URL/api/compose.deploy" -d '{"composeId":"<COMPOSE_ID>"}'`. `DOKPLOY_URL` and `DOKPLOY_API_KEY` come from the operator's local file `~/.config/dtsolar-deploy/dokploy.env`. After a failed first clone use `compose.deploy`, not `compose.redeploy` ("Compose file not found").
- **Secrets:** Dokploy env + operator's local mode-600 file only (default: gitignored repo-local `.env.dokploy.local`; an out-of-repo file such as `~/.config/dtsolar-deploy/dokploy.env` is equally valid). Never in the repo.
- **Config:** `TRUST_PROXY=2` (the origin is also reachable directly, so 3 would let clients spoof the forwarded IP; behind Cloudflare the throttle key is the edge IP), `SEED_DEMO=true` (restores seed-owned demo fields on every redeploy), `COOKIE_SECURE` default true, `CORS_ORIGIN=https://energy-ai.dtsolar.vn,https://dtsolar.rsrm.dev,https://helio-hub.rsrm.dev`.
- **Demo reset (#192):** a visitor who completes a ticket linked to a seeded alert closes that alert for good. Restore DTSOLAR and DEMO2 without recreating the stack: take a backup, set `DEMO_RESET_TOKEN` in the Dokploy env to a NEW random value, deploy, check the `migrate` log for `Demo reset done: ...`, then remove the variable. Non-demo tenants are untouched. Full runbook: [`docs/deploy.md`](deploy.md), section "Demo reset".

## 6. Final #12 result (main e580c5f, 2026-12-10)
The #12 run was on e580c5f. PR #199 (dashboard card and customer code) landed after it and was verified by its own tests and Playwright on a fresh DB, not by the #12 run.

L = fresh local stack, P = production. Full evidence was kept in the run's working directory (not in the repo). No version or SHA is exposed by the site, so P serving e580c5f was confirmed indirectly (CI green on main, behaviour added by e580c5f works on P).

| Area | Local | Production |
|---|---|---|
| Flow: landing → login → customer → site (capacity, brand, serial, connector) → monitoring Ngày/Tháng/Năm | OK | OK |
| Alert → AI analysis without detect first (evidence + confidence); same from dashboard card | OK | OK |
| Ticket + technician → Hoàn thành; completed ticket locks (409 on edit) | OK | OK |
| File upload/download (bytes identical) | OK | OK |
| Realtime on second browser context (kanban move ≤3 s) | OK | OK |
| New-company signup isolated; 5 cross-tenant GETs → 404 (ticket, site, customer, alert, file) | OK | OK |
| Controls | 187 crawled, 0 errors (dev-overlay button, already-active items and correct no-ops reclassified) | light pass, 10/10 screens clean |
| Bell badge clears, search, user menu, logout | OK | OK |
| No horizontal overflow at 1280×800 (10 screens) | OK | OK |
| Health `/api/v1/health` | n/a | `ok`, db up, redis up (HTTPS) |

**Untested:** submit paths of "Đổi người phụ trách", customer edit/delete confirmations, "Kiểm tra kết nối" on projects/add, customers bulk actions, "Xem bằng chứng" beyond text, connector forms other than Sungrow, maintenance row controls beyond the first of each kind, full per-control crawl on P, mobile and other viewports, chart content after "Tạo lại kịch bản sụt giảm", direct confirmation of the deployed SHA.

## 7. Known limits
- **Raw telemetry retention (#41)**: worker job `telemetry.purge-raw` (queue `telemetry`, daily 03:30) for `telemetry_samples` / `site_weather_samples`, cutoff = each org's clock minus `TELEMETRY_RAW_RETENTION_DAYS` (30). `TELEMETRY_RETENTION_MODE` `off|dry-run|delete`, default `dry-run` (logs would-delete counts, deletes nothing); enabling `delete` in production is a separate owner decision. Frozen demo-clock orgs (DTSOLAR) are skipped. Follow-up: `vendor_readings` retention; `drop_chunks` optimization.
- **Orphan file sweeper (#16)**: worker job `files.orphan-sweep` (queue `files`, daily 04:15) in `modules/files/worker/`. Reports blobs under `STORAGE_ROOT/organizations/` with no `files` row and live rows whose blob is missing; logs counts plus a bounded sample of ids/paths (never names or contents). **Dry-run by default**; it deletes only with `FILE_SWEEP_DRY_RUN=false`, and then only items older than `FILE_SWEEP_GRACE_HOURS` (default 24; blob mtime / row `created_at`), at most `FILE_SWEEP_MAX_DELETE` (1000) per direction per run. `FILE_SWEEP_MAX_SAMPLE` (20) bounds the log sample. Symlinks are never followed; paths escaping the root are never touched; the row direction is skipped if the subtree is unreadable. Row deletion is additionally withheld (reporting continues, warning logged, `rowDeleteSuppressed` set) when the walk saw no blobs at all while old live rows exist, when any directory was unreadable (`scanErrors`), or when more than 50% of at least 10 checked rows are missing (the majority guard applies only from 10 checked rows; small installs rely on dry-run as their protection). Dry-run evaluates the same guards and reports `rowDeleteSuppressed` (info log). Soft-deleted rows are deliberately ignored in both directions (their blob is not an orphan; a soft-deleted row is not reported missing). Since #15, `DELETE /files/:id` removes the blob itself right after the soft delete, so a soft-deleted row normally has no blob; the sweeper's behaviour is unchanged. Uploads stream to `STORAGE_ROOT/.tmp-uploads` (outside `organizations/`, so never scanned) and are renamed into place. #15 PR 1 done (streaming, blob delete, virus-scan decision: not implemented, documented). **#15 PR 2 (closes #15)**: per-org storage quota `FILE_ORG_QUOTA_BYTES` (default 5 GiB, 0 = unlimited; over -> 413, may overshoot slightly under concurrent uploads) and a per-org upload rate limit `FILE_UPLOAD_RATE_LIMIT` / `FILE_UPLOAD_RATE_WINDOW_SECONDS` (60 per 60 s; 429 + `Retry-After`; Redis down -> fails open, #13). The sweeper gained two more directions, both only REPORTING by default: (a) blobs of rows soft-deleted longer than the grace period (an unlink that failed or a crash) are reclaimed only with `FILE_SWEEP_DRY_RUN=false` **and** `FILE_SWEEP_RECLAIM_DELETED=true` (exactly `true`; anything else is off), under the same guards (scan errors, majority missing, max-delete cap), regular files at contained paths only, rows stay; (b) stale regular files in `STORAGE_ROOT/.tmp-uploads` older than `FILE_SWEEP_GRACE_HOURS` are deleted only with `FILE_SWEEP_DRY_RUN=false` (no symlinks, no recursion). **Nothing is deleted by default.** Switching the sweeper to delete mode or enabling reclaim in production is a separate owner decision, not part of #15.
- `/reports` shows impact metrics from `GET /api/v1/reports/impact` (#11); estimated/mock values carry a "mô phỏng" chip; survey rows are mock until edited in `impact_survey_items`.
- **Support chat / bug summary** use an OpenAI-compatible endpoint (`LLM_BASE_URL`, `LLM_API_KEY`, model `SUPPORT_MODEL`, default `gpt-6-luna`; plain `fetch`, `modules/support/ai/llm-client.ts`). Canned/template answers until both are set. Verified locally against the relay (#241); not yet verified on the deployed instance.
- **Bug reports** stay `pending` ("Chờ cấu hình GitHub") until GitHub is configured: GitHub App mode (`GITHUB_APP_*`, issues authored by `dtsolar-support[bot]`, preferred) or the `GITHUB_ISSUES_TOKEN` fallback (the PAT can be removed and revoked once App mode is confirmed in production); the sweeper then creates them within about 5 minutes. Real GitHub issue creation is not yet verified live.
- **Support worker is single-instance** (the `support` queue's ≥1 s GitHub spacing and re-enqueue safety rely on one consumer; see `docs/deploy.md`).
- Support reports: after `SUPPORT_REPORT_RETENTION_DAYS` the daily purge clears finished reports' data (metadata and GitHub link kept). There is no delete endpoint; reports already created on GitHub stay public there.
- Log trace: `app_logs` is purged daily after `LOG_RETENTION_DAYS`; there is no repo script for trace lookup, use the API (`docs/deploy.md`, "Tracing a problem").
- The dashboard card shows cause, confidence and actions but no evidence rows; the detail page is one click away. The card shows the latest existing analysis and creates one only on first run or an explicit "Phân tích lại" (#199).
- Opening an alert from the bell marks it seen.
- Notes of a completed ticket are `readOnly` (checklist `disabled`); the API rejects edits with 409.
- The AI is a rule-based stub behind `RootCauseAnalyzer`; FusionSolar and other vendors are simulated and data is marked "mô phỏng".
- A demo reset changes demo IDs (look the alert up by `fixtureKey=alert-la1-output-drop`) and logs demo users out.
- Settings → "Công cụ demo" → "Đặt lại kịch bản demo" (#386, `POST /demo/scenario/reset`) reopens the completed seeded alert without an operator reset: IDs and sessions are kept, the completed ticket stays as history.
- #192 reset limits: the `GET_LOCK` name is server-wide; file cleanup is best-effort; FK protection covers tenant-to-tenant FKs only.
- #185 snapshot cutoff: rows stamped up to 1 ms after the DB clock read can be included, the snapshot queries are not atomic, and the database session must stay in UTC.
- #196: the card's 409 recovery re-runs the analysis even when detect was skipped or is on cooldown.
- Very large KPI values can overflow cards (demo data fits).
- GitHub Actions warns that Node 20 is deprecated for checkout/setup-node.
- Customer codes are max(KH-####)+1 per org with unique-index retry (#199); KH-0127 on two environments was a per-org count, not a duplicate.
- Older residuals: auth/integrations throttle counters now live in the shared Redis (`<QUEUE_PREFIX>:throttle:*`, #13) and fail OPEN: if Redis is unreachable requests are not rate-limited and one rate-limited warning per minute is logged; two tabs refreshing together are covered by the Web Locks cross-tab lock plus the server grace window (#14, verified in a real two-tab browser run; browsers without `navigator.locks` rely on the grace window alone); uploads are streamed to disk (50 MB cap, per-org quota and rate limit, no virus scan; #15, #16); socket.io is now multi-instance safe via the Redis adapter (#17, see "socket.io across instances" under the current handoff); known follow-ups (#19 obsolete; #20, #21 and #22 closed) (#18 closed with offline checks only: `nginx -t` ok on 2026-12-16 (UTC) and a local PG backup/restore drill logged in `docs/backup.md`; PM2 start and `TRUST_PROXY=loopback` remain unverified owner steps for a self-hosted install; Dokploy is the production path), #156-#158, #169, #170.
- Customers polish (#21): `POST /api/v1/customers/:id/restore` (`customers:write`) and `GET /customers?deleted=true` (write only) with a "Hiển thị: Đã xóa" view and "Khôi phục" action on `/customers`; the KPI tiles now say "tạo mới trong 7 ngày qua" (`newLast7Days` counts creations). Sorting and the `/customers/[id]` detail page already existed and are covered by tests. Residuals: restore brings back only the customer row (sites deleted earlier stay deleted); no hard delete (follow-up); bulk actions untouched.
#197 resolved by #199.

## 8. Open risks / decisions
- Public demo login (`demo123`), accepted.
- The origin is reachable directly on the host IP (80/443), bypassing Cloudflare.
- Auth throttling keys on the Cloudflare edge IP, so buckets are shared between visitors.
- Host RAM and free disk are not visible through the Dokploy API; the host is shared with other apps.
- No backups are configured for the Dokploy volumes (see `docs/backup.md`).
- **Decision 7 — sidebar photo licence — OPEN:** the licence of the sidebar background photo is unconfirmed and must be cleared before public or commercial use. (Decisions 1–5 are tracked on #133.)
- Production leftovers from verification: non-demo test orgs `KTTK` and `KTCUOI` exist (no org-delete API); a completed test ticket `BT-250120-0079` and extra analysis versions on the seeded alert remain until the next demo reset.

## 9. Next work
- Pilot native Deye/Solis; implement the remaining native vendor adapters after receiving granted API references (#248).
- A real LLM behind `RootCauseAnalyzer` (Python service later; support chat already has a separate configurable provider).
- Backups for the Dokploy volumes.
- Restrict the origin to Cloudflare; rate-limit on the real client IP.
- Expose version/SHA on the site (no version endpoint today).
- Replace remaining transitional in-memory demo data; socket.io adapter (Redis-backed throttle done, #13).
- Resolve decision 7 and close the #133 minor visual differences if desired.

## Appendix: history (compact)
Sprint 0 (files, worker, realtime, scaffolds), D1 signup + dashboard, D2 customers, D3-D6 sites/telemetry/alerts/tickets, seed steps F4b-F4d (`seeds/steps/<NN>-<name>.ts`, idempotent, anchored on org `demo_now` 20/01/2025), Dokploy deploy (#187), demo reset (#192), final fixes (#195, #196). Seed details: run `npm run db:seed` on a fresh DB for the demo; an old dev DB keeps stale detector alerts. Roadmap: UI prototype with simulated data → complete workflows + inverter integration → pilot at DTSOLAR → trial customers.

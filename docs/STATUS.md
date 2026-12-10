# Status

Updated: 2026-12-10 (final E2E run at f642447, see below)

## Done
- Stack migrated to the official stack (`docs/stack.md`); contract in `docs/api-contract.md`.
- API (NestJS): auth (login, refresh with rotation + replay detection, logout, me), tenancy + RBAC (OWNER/MANAGER/TECHNICIAN/VIEWER), organizations, users, health, `RootCauseAnalyzer` stub (`POST /alerts/:id/analysis`), TypeORM migrations + idempotent seed, PM2 ecosystem, Nginx config, backup doc.
- Web (Next.js): landing `/`, `/login`, authenticated shell and section pages, API client with single-flight refresh, query hooks.
- Sprint 0 complete: files module (upload/download, tenant-checked, storage outside the repo), BullMQ worker process with `maintenance.purge-refresh-tokens`, socket.io `/realtime` gateway (JWT handshake, org rooms), empty `src/modules/*` scaffolds, `AUTH_THROTTLE_LIMIT` validated, web package renamed `@dt/web`.
- D1 done: `POST /auth/signup` (new tenant + default roles + OWNER + session in one transaction), web `/signup`, tenant-backed `GET /dashboard` (modules/reports; honest empty state for real orgs, DTSOLAR keeps simulated demo data transitionally). Plan: `docs/demo-flow-plan.md`.
- D2 done: `customers` table + `/api/v1/customers` CRUD (search/filter/pagination/KPI summary, soft delete, 409 on duplicate code, `customers:read|write` + migration for existing roles), DTSOLAR's 8 customers are real seeded rows, dashboard customer KPI is a real count for every org, web `/customers` per `docs/design/04-customers.png` (proof: `docs/design/proof/customers.png`, `customers-new-org.png`). Sites/capacity columns show 0 / "—" until D3.
- Transitional demo endpoints (plants, tickets) serve in-memory data, flagged simulated ("mô phỏng").

## Next work — source of truth
The demo milestone (https://github.com/yanmad27/helio-hub/milestone/1) and its issues are the source of truth for remaining work; acceptance criteria live in the issues. `docs/demo-flow-plan.md` holds the binding cross-slice decisions. Rule: build the stable **core** first (`apps/api/src/core/**`, `apps/api/src/common/**`, `apps/api/src/database/migrations/helpers/**`, `apps/web/src/core/**`, `packages/shared/**`); features only use core, never modify it (missing capability → a separate `core` issue lands first).

Core (p0):
- #1 C1 Backend core — data & HTTP conventions
- #2 C2 Backend core — infrastructure helpers (config, logging, queues, realtime, file linkage)
- #3 C3 UI core — tokens, layout, primitives
- #4 C4 UI core — composites, data pattern, component catalog
- #5 C5 Refactor dashboard and customers onto UI core
- #6 C6 Core enforcement — lint import boundaries, CI core-guard + CODEOWNERS check

Features (in order):
- #7 D3 Sites, devices and multi-vendor connectors (+ /projects, /projects/add) — p0
- #8 D4 Telemetry ingestion + site monitoring day/month/year + dashboard aggregates — p0
- #9 D5 Detection + alerts + evidence-based AI analysis + /alerts-analysis — p0
- #10 D6 Tickets + technician provisioning + kanban/history + realtime; remove src/demo — p0
- #11 D7 Impact metrics (/reports) — p1
- #12 Final end-to-end demo acceptance run — p0

Demo fixture specification (every seeded figure with source tag and owner issue F4b/F4c/F4d, demo_screen_summaries rows, ticket KPI arithmetic): `docs/demo-fixture-spec.md` (#73).

Known limits / follow-ups (p2): #13 throttle store → Redis · #14 two-tab refresh logout · #15 uploads (memory/quota/delete/scan) · #16 orphan file sweeper · #17 socket.io Redis adapter · #18 deploy verification (nginx -t, PM2, backup drill) · #19 tinyint migration diff · #20 Playwright in repo · #21 customers polish · #22 seed date anchor.

## Known residuals
- Auth throttle storage is in-memory (per PM2 instance, not shared).
- Two tabs refreshing concurrently with the same token log the user out (replay detection).
- Files: whole upload buffered in memory (50 MB cap); no virus scan, no file delete endpoint, no per-entity authorization beyond org + permission.
- socket.io is single-instance only until the Redis adapter/sticky sessions are added (docs/stack.md).
- Demo endpoints (plants/tickets, DTSOLAR dashboard numbers) are in-memory, no DTO validation, simulated.
- `nginx -t` not run.
- Dashboard `aiSuggestion` is hardcoded; no Playwright e2e.
- Mockup dates are 14–20/01/2025; seed anchors on 2026-12-09.

- Customers: no restore/hard delete, no bulk actions or sorting controls, "Xem chi tiết" opens the edit drawer (no separate detail page), list/summary `newLast7Days` counts creations not status changes.
- Playwright proof scripts are ad hoc (not in repo).

## Seed (F4b, #74)
`npm run db:seed` = orgs/users, then every `apps/api/src/database/seeds/steps/<NN>-<name>.ts` (default export `SeedStep`) in filename order: 10 org clock (`demo_now` 20/01/2025 12:45 VN, set only while NULL), 20 customers (126), 30 sites + devices (158 sites, 86,24 MWp; devices only on the 11 named sites), 40 telemetry (named sites only), 50 alerts. F4c/F4d add a file with the next free number; the runner is not edited. Data: `seeds/dtsolar-fixture.ts` (pure, deterministic, spec sections 2-3). Idempotent: rows keyed by code/slug/serial, only differing rows are updated, soft-deleted rows are never resurrected, a re-run is a no-op (`test/seed-fixture.e2e-spec.ts`). Runtime (local docker MySQL): fresh DB ~3 s, re-run ~0.8 s, plus ~1 s build. In jest, `runSeed` takes ~5 s. Limit: the customers API still defaults to `name` sort; page 1 of the spec needs `created_at desc, id desc` (Q1, not in this PR).


## Seed (F4c, #75)
Steps added after F4b: `40-telemetry` now generates the 11 named sites ON `demo_now` (01/01/2025 .. 20/01/2025 12:45 VN, drop scenario anchored 20/01, nothing after demo_now; orgs without `demo_now` keep the real clock). A DB seeded earlier on the real clock converges (named sites' telemetry after demo_now is purged and regenerated). `45-daily-aggregates` writes the Long An 1 domain figures into the records: PR 78,4 % (20/01) / 77,1 % (19/01) via `telemetry_daily.irradiation_kwh_m2` (+ that day's weather irradiance scaled), and the 05:30Z samples of INV-01..07 (exact V/A/°C, mean 52,6 °C). `60-screen-summaries` upserts the 10 `demo_screen_summaries` rows S1-S10 (range `W7` dashboard/customers, `D20` monitoring; scope `org` or the long-an-1 id). `45` also converges INV-02 device status to `warning` (F7 derives "Cảnh báo nhẹ" from device status). A site is skipped only when all four telemetry tables have full coverage, else rebuilt. `50-alerts` now detects on the org's `demo_now`. Data: `seeds/dtsolar-summaries.ts`. Tests: `test/seed-telemetry.e2e-spec.ts` (rows, figures, no-op re-run, old-DB convergence). Runtime (local docker MySQL): fresh DB ~3 s, re-run ~3 s with no row written (telemetry steps skip complete sites). Limit: energy/samples stay as simulated, so the 20/01 PR is exact only through `telemetry_daily`; endpoint-level assertions follow once F5/F7 merge.
### Seed: alerts, analyses, tickets (F4d, #76)
Steps `50-alerts` (12 AUTHORED alerts, keyed by `fixture_key`, the detector is no longer run for DTSOLAR; also `organizations.last_detection_at` = 2025-01-20T03:30Z), `55-analyses` (v1 `fixture-v1` for each, spec 6.1/6.2), `70-technicians` (6 users, demo password), `75-tickets` (94 tickets BT-… with `ticket_events` reproducing KPIs 24/12/4/38 and 21/11/6/32, board 6/12/4/38; `ticket_sequences` raised to 78 for 250120 so the next live ticket is BT-250120-0079), `78-alert-seen` (per-user seen marks, every user's bell = 3), `80-attachments` (2 files of BT-250116-0043 + placeholder bytes under `STORAGE_ROOT`). Data: `seeds/dtsolar-alerts.ts`, `seeds/dtsolar-tickets.ts` (pure; the ticket table is spec 7.5). Idempotent by natural key (alert `fixture_key`, analysis `(alert, version 1)`, ticket `code`, user `email`, file `(ticket, name)`); upserts rewrite identical values so a re-run changes nothing, an old dev DB converges in place (same ids). The seed deletes NO other alert (live detection creates unkeyed simulated `output_drop` rows): a DB seeded before F4d keeps its old detector alerts, so use a fresh DB (`db:up` + `db:migrate` + `db:seed`) for the demo. Test: `test/seed-alerts-tickets.e2e-spec.ts` (endpoint figures, checksum no-op, converge). Seed runtime: fresh ~5 s, re-run ~3 s (incl. build). Limits: `POST /alerts/:id/analysis` on a fixture alert still adds a rule-based v2 (the `fixture-v1` row stays as v1). A reseed prunes analysis versions v2+ of the twelve fixture alerts (tickets repointed to v1) so the pinned text stays the displayed one; alert #1 keeps exactly the 3 authored evidence rows.


## Readiness roadmap
UI prototype with simulated data → complete business workflows + inverter data integration → pilot at DTSOLAR measuring KPIs → trial customers + paid validation.

## Final end-to-end run (#12, app SHA f642447, 2026-12-10)
Full report: `docs/design/proof/e2e/REPORT.md` (screenshots, `commands.txt`, matrix, duplicate and isolation tables, defects). Evidence-only PR #150 (Refs #12). Scripts: `scripts/e2e/`.
- **Result:** matrix PASS 6 · PARTIAL 2 · FAIL 0 (was PASS 2 · PARTIAL 5 · FAIL 1 at 2e76391). Pins: bcf93a1 (bootstrap, new-org journey, duplicates, isolation) and f642447 (bootstrap again, DTSOLAR rehearsal, copy audit). The new-org journey is valid for bcf93a1 only (the UI changed by f642447) and must be re-run at the final SHA after the parity work.
- **Usable now:** the new-org journey (signup → customer → Huawei + Growatt site → day/month/year, mode and date kept on reload → detection → analysis → ticket → technician → Hoàn thành, reload at each stage) and the DTSOLAR 7-step script (alert `alert-la1-output-drop`, 86 % confidence, 3-step plan, ticket BT-250120-0079, completion) both complete in a real browser; scripted DTSOLAR run 39.6 s (limit 10 min) with zero console errors. Repeat detection and repeat tickets make no duplicates (409 after completion). 21/21 cross-tenant probes answer 404.
- **Bootstrap:** typecheck, lint, build and `npm test` (API 503, web 467) pass on a freshly seeded DB. `npm test` is NOT self-contained: seed-invariant API tests fail on a DB that already holds demo data (N2 in the report).
- **Open defects:** #156 (`npm run dev` pins web to :3000), #157 (seed oddities: doubled site-name prefix, Long An 1 org-wide figures, serials in events), #158 (dashboard PR dip on the partial day). Found in this run: #169 (Settings re-arm select lists 50 of 158 sites and omits the demo site; #152 incomplete), #170 (seed-invariant API tests fail on a DB that already holds demo data).
- **Unmet / limits:** criterion 7 (`npm run dev` as one command not exercised) and 8 (core-path audit of feature PRs not done) are PARTIAL (criterion 1 passes at bcf93a1 only). Not tested: human-paced timing, technician login, two-tab realtime, mobile, the new-org journey at f642447.
- **Design parity (#133):** the independent review at f642447 (latest #133 comment) rates all six screens "matches except minor", no major differences. It is NOT a 100 % match: about 50 minor size, weight and colour differences stay open in #133 (UNMET until closed). **Product decisions 1–5 are open (UNMET)**, tracked on #133; they are recommendations, not authorised defaults.

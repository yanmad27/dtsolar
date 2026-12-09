# Status

Updated: 2026-12-09

## Done
- Stack migrated to the official stack (`docs/stack.md`); contract in `docs/api-contract.md`.
- API (NestJS): auth (login, refresh with rotation + replay detection, logout, me), tenancy + RBAC (OWNER/MANAGER/TECHNICIAN/VIEWER), organizations, users, health, `RootCauseAnalyzer` stub (`POST /alerts/:id/analysis`), TypeORM migrations + idempotent seed, PM2 ecosystem, Nginx config, backup doc.
- Web (Next.js): landing `/`, `/login`, authenticated shell and section pages, API client with single-flight refresh, query hooks.
- Sprint 0 complete: files module (upload/download, tenant-checked, storage outside the repo), BullMQ worker process with `maintenance.purge-refresh-tokens`, socket.io `/realtime` gateway (JWT handshake, org rooms), empty `src/modules/*` scaffolds, `AUTH_THROTTLE_LIMIT` validated, web package renamed `@dt/web`.
- D1 done: `POST /auth/signup` (new tenant + default roles + OWNER + session in one transaction), web `/signup`, tenant-backed `GET /dashboard` (modules/reports; honest empty state for real orgs, DTSOLAR keeps simulated demo data transitionally). Plan: `docs/demo-flow-plan.md`.
- Transitional demo endpoints (customers, plants, tickets) serve in-memory data, flagged simulated ("mô phỏng").

## Next steps (ordered)
1. Demo flow (slices D2-D7 in `docs/demo-flow-plan.md`): landing ✔ → signup ✔ → create customer → add site (capacity, inverter brand, serial; multi-vendor connectors Huawei FusionSolar, Growatt, Deye, Sungrow mocked behind a connector interface) → site monitoring day/month/year charts on seeded telemetry → alert → AI analysis (evidence + confidence) → maintenance ticket + technician → track to completion.
2. Impact-metrics view (typed, real DTSOLAR numbers replace mocks, label "mô phỏng").

## Known residuals
- Auth throttle storage is in-memory (per PM2 instance, not shared).
- Two tabs refreshing concurrently with the same token log the user out (replay detection).
- Files: whole upload buffered in memory (50 MB cap); no virus scan, no file delete endpoint, no per-entity authorization beyond org + permission.
- socket.io is single-instance only until the Redis adapter/sticky sessions are added (docs/stack.md).
- Demo endpoints (customers/plants/tickets/dashboard) are in-memory, no DTO validation, simulated.
- `nginx -t` not run.
- Dashboard `aiSuggestion` is hardcoded; no Playwright e2e.
- Mockup dates are 14–20/01/2025; seed anchors on 2026-12-09.

## Readiness roadmap
UI prototype with simulated data → complete business workflows + inverter data integration → pilot at DTSOLAR measuring KPIs → trial customers + paid validation.

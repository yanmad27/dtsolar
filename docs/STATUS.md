# Status

Updated: 2026-12-09

## Done
- Stack migrated to the official stack (`docs/stack.md`); contract in `docs/api-contract.md`.
- API (NestJS): auth (login, refresh with rotation + replay detection, logout, me), tenancy + RBAC (OWNER/MANAGER/TECHNICIAN/VIEWER), organizations, users, health, `RootCauseAnalyzer` stub (`POST /alerts/:id/analysis`), TypeORM migrations + idempotent seed, PM2 ecosystem, Nginx config, backup doc.
- Web (Next.js): landing `/`, `/login`, authenticated shell and section pages, API client with single-flight refresh, query hooks.
- Transitional demo endpoints (customers, plants, tickets, dashboard) serve in-memory data, flagged simulated ("mô phỏng").

## Next steps (ordered)
1. Sprint 0 remainder: files module, BullMQ worker + sample job (enqueue → complete proof), socket.io gateway, empty module scaffolds (`src/modules/*`).
2. Demo flow: landing ✔ → company signup + login → create customer → add site (capacity, inverter brand, serial; multi-vendor connectors Huawei FusionSolar, Growatt, Deye, Sungrow mocked behind a connector interface) → site monitoring day/month/year charts on seeded telemetry → alert → AI analysis (evidence + confidence) → maintenance ticket + technician → track to completion.
3. Impact-metrics view (typed, real DTSOLAR numbers replace mocks, label "mô phỏng").

## Known residuals
- Auth throttle storage is in-memory (per PM2 instance, not shared).
- `AUTH_THROTTLE_LIMIT` is not validated (NaN disables the throttle).
- Two tabs refreshing concurrently with the same token log the user out (replay detection).
- `refresh_tokens` rows are not purged (worker job later).
- Demo endpoints (customers/plants/tickets/dashboard) are in-memory, no DTO validation, simulated.
- `nginx -t` not run; socket.io cluster strategy undecided.
- Dashboard `aiSuggestion` is hardcoded; no Playwright e2e.
- Mockup dates are 14–20/01/2025; seed anchors on 2026-12-09.

## Readiness roadmap
UI prototype with simulated data → complete business workflows + inverter data integration → pilot at DTSOLAR measuring KPIs → trial customers + paid validation.

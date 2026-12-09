# Status

Updated: 2026-12-09

- Docs, CLAUDE.md, design screenshots: done.
- Code skeleton (domain/api/web): being built by another peer in parallel (verify state with `git log`).

## Next work (priority = demo path)
1. Login + app shell (sidebar, topbar with tenant DTSOLAR, search, bell).
2. `/dashboard` (KPIs, 7-day chart, status donut, recent alerts, AI suggestion).
3. `/sites/long-an-1/monitoring` (KPIs, day curve, weather, events, inverter table).
4. `/alerts-analysis` with AI root-cause panel (`POST /alerts/:id/analysis`) and "Tạo phiếu bảo trì".
5. `/maintenance` kanban + detail drawer, create ticket + assign technician, status updates to `hoan_thanh`.
6. `/customers`, `/projects/add` (static-ish forms), then `/projects`, `/monitoring`, `/reports`, `/settings` as placeholders.
7. Rehearse the 7-step demo end to end; fix seed numbers.

## Known mockup quirks
- Site monitoring shows capacity 86,24 MWp (equals portfolio total on dashboard); pick a plausible per-plant capacity in seed and don't treat the mockup number as binding.
- Mockup dates are 14–20/01/2025; seed "today" = 20/01/2025.

# Status

Updated: 2026-12-09

## Done (skeleton)
- Domain (`@helio/domain`): types, deterministic seed (today = 2026-12-09, 10 plants across Huawei/Sungrow/SolarEdge/Growatt/SMA), `RootCauseAnalyzer` + stub.
- API: auth, dashboard, customers, plants, timeseries, alerts, `POST /alerts/:id/analysis`, tickets (`GET`, `POST`, `PATCH`), technicians. Smoke tests incl. ticket create → assign → `hoan_thanh`.
- Web: shell (green sidebar, topbar), login, dashboard, placeholder routes; ticket query/mutation hooks in `src/api/hooks.ts` (no UI yet).
- Proof of shell: `docs/design/proof/dashboard.png`.

## Next steps (follow the 7-step demo)
1. Login → dashboard polish.
2. `/sites/long-an-1/monitoring` (KPIs, day curve, weather, events, inverter table).
3. Output-drop alert `alert-la1-output-drop` surfaced in dashboard/monitoring.
4. `/alerts-analysis`: AI root cause with evidence + confidence; "Tạo phiếu bảo trì".
5. Create ticket + assign technician (`POST /tickets`) in `/maintenance`.
6. Kanban to completion (`PATCH /tickets/:id`: Mới tạo → … → Hoàn thành) + detail drawer.
7. Multi-vendor `DataAdapter` interface + mocked vendors (FusionSolar, SEMS, Solarman, Growatt, Deye, Sungrow), plants spread across them.
8. Impact-metrics view/endpoint: typed `ImpactMetrics` in `@helio/domain`, mock values replaceable by real DTSOLAR numbers (label "mô phỏng").
9. Then `/customers`, `/projects/add`, other placeholders; rehearse the demo end to end.

## Readiness roadmap
Now: UI prototype with simulated data → Next: complete business workflows + inverter data integration → Then: pilot at DTSOLAR measuring KPIs → Then: trial customers + paid validation.

## Known limits
- Dashboard `aiSuggestion` is hardcoded in the API.
- Web bundle > 500 kB (no code splitting).
- No Playwright e2e.
- Ticket changes are in memory; lost on API restart.
- Monitoring mockup shows 86,24 MWp for one plant (equals portfolio total); seed uses plausible per-plant capacity instead.
- Mockup dates are 14–20/01/2025; code anchors on 2026-12-09.

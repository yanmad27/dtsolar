# Demo-flow plan

Sequential slices, pushed per accepted slice:
D1 signup/session + minimal real dashboard
D2 customers (MySQL) + /customers screen
D3 sites/devices/connectors (multi-vendor mocked) + /projects, /projects/add
D4 telemetry ingestion + monitoring day/month/year + dashboard aggregates
D5 detection + alerts + evidence-based AI analysis + /alerts-analysis
D6 tickets + technician provisioning + kanban/history + realtime (worker→API transport)
D7 impact metrics (/reports)

Cross-slice decisions:
- Every slice that replaces a DemoController (apps/api/src/demo) handler REMOVES that handler in the same slice. No two controllers serve the same route. src/demo is deleted by D6 at the latest.
- Sites are addressed by `/api/v1/sites/:id` (decimal-string BIGINT id). Sites also carry a per-org unique `slug`. Web route `/sites/[siteId]/monitoring` uses the id. `/plants/*` routes are retired when sites land (D3). DTSOLAR seed keeps fixture keys: site slug `long-an-1` ("NM ĐMT Long An 1"), alert fixture key `alert-la1-output-drop` (stored e.g. as alerts.fixture_key or code) — demos and docs may reference them.
- Permissions: each slice adds its PermissionCodes to @dt/shared + ROLE_PERMISSIONS, AND a migration (or idempotent seed step run by migration) updating existing roles' permission JSON for all orgs; signup creates default roles from ROLE_PERMISSIONS.
- Every new tenant must be able to run the whole demo: new orgs get simulated telemetry for the sites they create (D4), and a tenant-local way to create technician users (D6). Synthetic data, analysis and impact estimates stay labelled "mô phỏng".
- Every cross-entity reference in a request (customerId, siteId, deviceId, alertId, assigneeId) is verified to belong to the caller's org (404 otherwise). Test it.
- Dashboard: from D1 on, GET /api/v1/dashboard is tenant-backed (real counts, honest empty states; aiSuggestion nullable). Later slices extend it.
- Final acceptance (after D6): one browser journey from a NEW organization: signup → customer → site → monitoring (day/month/year) → detection → analysis → ticket → assign technician → complete; reload persists; repeat detection creates no duplicate alert; tenant isolation holds.
- Lane split (issue #7 -> #32 API, #33 web): the API lane (D3a→D4a→D5a→D6a→D7a) owns entities, migrations, seeds, the shared feature barrel, the dashboard service and worker registration; the web lane (D3b→D4b→D5b→D6b→D7b) owns `hooks.ts`, Shell, pages and browser proof, each web child starting after its API child is accepted. #7 closes when both D3a and D3b are accepted. D3a delivered: sites/devices/connectors API, DTSOLAR's 10 plants as `sites` (4 vendors), `/plants` removed, dashboard and customer counts from `sites` (docs/api-contract.md "Sites, devices, connectors").

- D4a delivered (API lane): deterministic simulated telemetry in MySQL for every site (DTSOLAR via seed, new sites via the `telemetry.generate-site` worker job), `GET /sites/:id/monitoring`, `POST /sites/:id/telemetry/simulate`, real dashboard aggregates (docs/api-contract.md "Telemetry & monitoring").
- **Simulation scenario and D5 detection window**: every site has `output_drop` by default (new sites armed on their creation day, `anchor_date` = creation day UTC+7). On the anchor day and the day before it, ONE inverter (2nd by id; `INV-02` on long-an-1) produces `drop_percent` % (18,0; long-an-1 18,7) less than its stored trailing 7-day mean for the same slots, at any cut-off time. D5 must compare, per inverter, the energy of local day `D` from 00:00 to the evaluation time with the mean of the same elapsed window of the previous 7 days, for `D = today` and `D = today − 1` (latest complete day), and raise when the change is ≤ −15 % (`inverterTrailingComparison`, `OUTPUT_DROP_DETECTION_WINDOW` in `modules/telemetry/trailing-comparison.ts`). Default UI date (today UTC+7) reaches it on the arming day and the next; later days need `POST /sites/:id/telemetry/simulate` (re-arm on today) — D4b/D5 UI should offer that action ("Tạo lại kịch bản mô phỏng") and the demo script should re-arm DTSOLAR before a live run.

## D5a delivered (issue #44)
- Alerts + versioned analyses are MySQL-backed (`alerts`, `alert_analyses`); detection is `POST /sites/:id/detect` over `inverterTrailingComparison` with the before/after generation-state check; the demo alert/analysis routes in `src/demo` are removed (no two controllers per route; `src/demo` keeps tickets/technicians until D6). `alert-la1-output-drop` is now `alerts.fixture_key` (seed-detected, −18,7 %, `long-an-1` INV-02); the dashboard alert list, open-incident KPI and `aiSuggestion` are real. Contract and limits: `docs/api-contract.md` "Alerts & analysis". D5b (web) reads `GET /alerts`, `GET /alerts/:id`, `POST /alerts/:id/analysis`, `GET /alerts/:id/analyses`, `POST /sites/:id/detect`; D6 references `alert_analyses.id`.
- D5b note: `title`, `description`, `explanation`, `cause`, recommendation texts and the dashboard `aiSuggestion` strings are plain text with user-controlled parts (site name, serial). Render them escaped (no `dangerouslySetInnerHTML`, no markdown). `GET /alerts/:id/analyses` is now an envelope; `POST /alerts/:id/analysis` can return 409 (regenerating, or run detection again) and returns the same version when nothing changed; `POST /sites/:id/detect` may answer `cooldown: true`.

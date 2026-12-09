# Demo-flow plan (Lead-owned; adopted after plan review 3)

Sequential slices, one writable Peer each on main, Codex review (+ security review for auth/tenant-reference/mutation-heavy slices) before push, push per accepted slice:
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

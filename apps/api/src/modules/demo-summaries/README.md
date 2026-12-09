# demo-summaries

Authored figures (R2) that domain data cannot express, stored in `demo_screen_summaries`
(`organization_id, screen, metric_key, scope_key='org', range_key, value JSON`, unique on all five).

- `DemoSummariesService.find(orgId, screen, metricKey, scopeKey, rangeKey)` → parsed value or `null`; always org-scoped.
- `isDefaultW7Window(orgId, from, to)` → true only when the org has `demo_now` and `[from, to)` is its 7 VN days ending today (`w7Window`).
- Callers use a row only when the window is the default one, then flag the figure `authored: true`; everything else is computed from domain data.

First user: customers KPI `active.previous` (`customers` / `kpi.active.previous` / `org` / `W7`, value `{"previous":107}`).
F5 (dashboard) and F7 (monitoring) reuse this module (import `DemoSummariesModule`); do not add parallel tables.

F7 monitoring: `('monitoring', <metric key>, <site id>, 'D<dd>')`, only for the org-now day of an org with `demo_now` (see `MonitoringService.authored`, docs/api-contract.md).

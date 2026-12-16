# PostgreSQL demo-flow proof (#304 item 8)

Proof that the north-star demo flow runs end to end in a real browser (Playwright, Chromium) on the PostgreSQL 17 + TimescaleDB build, after a fresh seed and after a demo reset, with the worker running.

- Base commit: `9fe6d1f` (`issue-304-postgres`, PR-G). Stack: API `:4601`, web `:4602` (production build), worker, Redis; Postgres in the compose `postgres` service.
- Database: `dtsolar_demo8_17544` (fresh: `db:migrate` + `db:seed`, 2 orgs). Reference DB for the reset comparison: `dtsolar_demo8_17544_ref` (fresh seed). Both dropped afterwards.
- Scripts: `scripts/e2e/*.mjs` (issue #12), run from an empty temp dir with Playwright 1.65.2. Nothing in the repo was changed for this; demo passwords were substituted in the temp copies only.
- Screenshots: `screenshots/` (1440x900, Vietnamese UI). Simulated data is labelled "mô phỏng" (login footer, monitoring banner and chips, e.g. `07-monitoring-year.png`).

## Deviations from the scripts as committed (temp copies only)

1. A first-run onboarding tour (added after #12) overlays new-org pages and blocks clicks. The temp `lib.mjs` got a locator handler that clicks "Bỏ qua".
2. `AUTH_THROTTLE_LIMIT=1000` (env override) after the default `10`/min returned `429` on `POST /auth/login` because the scripts log in many times in a minute. k2, j10 and iso failed on that first and passed on re-run (3 s, 21 s, 0 s failed attempts; not counted below).
3. j4 hard-codes `sites/159`; after the reset the new org's site is `319`, so the post-reset j4 was run with that id (`r-j4b`). `r-j4` (unpatched) failed only on that id.
4. The scripts print evidence rather than assert. Exit code 0 was read together with the printed output (see notes).

## North-star steps

| Step | After fresh seed | After demo reset | Screenshot |
|---|---|---|---|
| Landing `/` | pass | n/a | `00-landing.png` |
| Company signup | pass (j1) | pass (r-j1) | `01-signup.png` |
| Login `DTSOLAR` | pass (dts step 1) | pass | `02-login-dtsolar.png` |
| Create customer | pass (j2) | pass (r-j2) | `03-customer-created.png` |
| Add site, vendor connector shown (Growatt, Huawei) | pass (j3) | pass (r-j3) | `04-site-added-vendor.png` |
| Monitoring day / month / year | pass (j4) | pass (r-j4b) | `05-…day`, `06-…month`, `07-…year` |
| Alert `alert-la1-output-drop` (NM ĐMT Long An 1, −18,7 %) | pass (dts 4) | pass | `11-alert-la1-after-reset.png` |
| AI root cause: evidence + confidence (86 %) | pass (dts 5) | pass | `08-…seed`, `12-…after-reset` |
| Maintenance ticket + technician (Đỗ Thành Nam) | pass (dts 6) | pass | `09-…seed`, `13-…after-reset` |
| Mới tạo → Đang xử lý → Chờ khách xác nhận → Hoàn thành | pass (dts 7; j10 on the new org) | pass | `10-…seed`, `14-…after-reset` |

## Script results and timings

| Script | After seed | After reset |
|---|---|---|
| j1 signup | exit 0, 4 s | 4 s |
| j2 customer | 8 s | 8 s |
| j3 site | 9 s | 9 s |
| j4 monitoring day/month/year | 21 s | 20 s (with site id fix) |
| j5 / j6 detection, alert, analysis | 12 s / 25 s | 12 s / 25 s |
| k1, x11, j7, j8, j9 | 9, 9, 9, 6, 18 s | not re-run |
| k2 re-analysis | 14 s: versions stay `[1]` (idempotent: the evidence did not change; #12 saw `[2,1]` only because it had) | not re-run |
| j10 ticket lifecycle (new org) | 24 s; transitions `moi_tao → dang_xu_ly → cho_khach_xac_nhan → hoan_thanh`, alert → `da_xu_ly`, re-create after resolve = 409 | not re-run |
| iso tenant isolation | 1 s: 21/21 cross-tenant requests returned 404 | not re-run |
| **dts** (7-step DTSOLAR rehearsal) | **37.1 s** (4.1 / 2.0 / 7.0 / 5.6 / 1.3 / 10.3 / 6.9) | **37.2 s** (4.1 / 2.0 / 7.1 / 5.6 / 1.3 / 10.3 / 6.9) |
| m1 `/monitoring` search | 8 s | 7 s |

Browser console/page errors captured by dts: none in either run (`[]` for all 7 steps).

## Worker and log check

The worker started 13:44:26 UTC and ran until 13:56 UTC (about 12 min, > 3 min required) through both phases and the reset.

- Integrations poll (`IntegrationsProcessor` job `poll#repeat:vendor-poll:*`, expireStale + due): ran every minute and completed each time (12 completions, 13:45 to 13:56).
- `telemetry.generate-site` jobs (sites created in the journey) and `support.sweep-pending` completed.
- Grep of api, worker and web logs (case-insensitive) for `error|QueryFailedError|SQLSTATE|syntax error|ECONN|deadlock`: **0 matches** each. Postgres server log for the demo DB: **0** `ERROR`/`FATAL`.

## Demo reset (`DEMO_RESET_TOKEN`, `node dist/database/seeds/demo-reset.js`)

Output: `Demo reset done: orgs DTSOLAR, DEMO2 (rows deleted 196390, files removed 2), re-seeded`. The e2e orgs created by the scripts were left untouched (`orgs_total` 7 before and after).

DTSOLAR counts: before reset (after the rehearsal had resolved an alert and completed a ticket), a separate fresh-seeded reference DB, and after reset:

| Table | Before reset | Fresh seed (ref) | After reset |
|---|---|---|---|
| customers | 126 | 126 | 126 |
| sites | 158 | 158 | 158 |
| devices | 40 | 40 | 40 |
| alerts | 12 | 12 | 12 |
| alerts open (`mo`) | 6 | 7 | 7 |
| tickets | 95 | 94 | 94 |
| tickets `hoan_thanh` | 71 | 70 | 70 |
| users | 10 | 10 | 10 |
| telemetry_samples | 30131 | 30131 | 30131 |
| alert_analyses | 12 | 12 | 12 |

Screenshots 12–14 are separate post-reset captures (second dts run) that are byte-identical to 08–10 because the demo clock is frozen at 20/01/2025 and the reset restores identical data; the reset evidence is the count table above.

After the reset, `alert-la1-output-drop` is open again and the dts rehearsal passes unchanged.

## Search spec

`apps/api/test/search-accent.e2e-spec.ts`: fresh org via signup, fixtures via the API, cleanup afterwards (no leftover org). 36 cases, green under `TZ=UTC` and `TZ=Asia/Ho_Chi_Minh`:

- "ha noi", "HA NOI", "hà nội", "HÀ NỘI", mixed case, exact → finds "Hà Nội" in customers, sites and global search.
- "da nang", "DA NANG", "đà nẵng", "ĐÀ NẴNG" → finds "Đà Nẵng": **đ/Đ folds to d with the shipped unaccent rules** (no D3 gap).
- NFD-decomposed "Hà Nội" and "ĐÀ NẴNG" find the NFC-stored names.
- `%` and `_` are literal (`50%off` does not match `50xoff`, `a_b` not `axb`; `%%` and `__` match nothing).
- A folded query does not leak across organizations.
- Org-code login: lowercase, mixed-case and padded codes, upper-case email, wrong code → 401; `dtsolar` logs into DTSOLAR on a seeded DB.

## Not covered

The scripts were not run in CI and are not part of `npm test`. Vendor cloud adapters (Deye/Solis native polling) were not exercised: the DTSOLAR demo and the journey use simulated data, so the poll job ran without a real vendor to call.

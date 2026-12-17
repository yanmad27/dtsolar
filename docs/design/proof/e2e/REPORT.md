# Final end-to-end acceptance run — issue #12 (PostgreSQL)

Refs #12. Evidence-only run: no application code, core path, migration or seed was changed. This change adds only `docs/design/proof/e2e/**`, `scripts/e2e/**` (selector/id fixes, listed in §1) and one line in `docs/STATUS.md`.

History: the previous run (MySQL era, pinned `bcf93a1`/`f642447`, PR #150) was PASS 6 · PARTIAL 2; the run before it (`2e76391`) PASS 2 · PARTIAL 5 · FAIL 1. This report replaces both; their screenshots and JSON are overwritten or deleted (§11).

## Verdict
Every #12 criterion has a verdict with evidence at the final pin: **PASS 8 · PARTIAL 0 · FAIL 0**. The new-org journey (signup → customer → 2-vendor site → day/month/year → detection → analysis → ticket → technician → Hoàn thành) ran in a browser on the final UI with a reload at each stage; repeat detection / repeat ticket make no duplicates; 21/21 isolation probes answer 404; the DTSOLAR 7-step script ran in **38.3 s** (limit 10 min) with **zero console errors or warnings**; `npm run dev` starts api + worker + web as one command; all 22 PRs since #167 that touched a core path carried the `core` label.

Three non-blocking defects were found and filed: #358 (Settings re-arm cannot restart a completed demo; the supported reset is the operator `DEMO_RESET_TOKEN` runbook), #359 (month/year navigator still shows a day picker), #360 (KPI value truncated "1.041,3 k…"). None stops the demo. Pixel parity is no longer a #12 goal (#133 closed: remaining minor pixel differences accepted; decisions 1–5 "current behaviour on main stands"); decision 7 (sidebar photo licence) is OPEN and is a delivery risk, not a #12 criterion.

## Pinned SHA
| SHA | What ran on it |
|---|---|
| `67ef435ae1c49a8e7c73eaf5c67633a42a090be9` (origin/main, single pin for the whole run) | fresh clone: `npm ci`, migrate, seed, typecheck, lint, build, `npm test`; DB recreated; `npm run dev` as one command; new-org journey, duplicates, isolation, DTSOLAR rehearsal, copy audit, re-arm and `/monitoring` search probes |

Nothing landed on main during the run (`git fetch` at start: origin/main = 67ef435).

## Environment
| Item | Value |
|---|---|
| OS / tools | macOS 26.6 (Darwin 25.6.0, arm64), Node v26.10.0, npm 11.19.1, Docker 29.8.2 |
| Browser | Playwright 1.65.2 Chromium, headless, 1440×900, locale vi-VN |
| Stack | own compose project `dtsolar-e2efinal`: `timescale/timescaledb:2.32.3-pg17` on `127.0.0.1:5447`, `redis:7` on `:6399`; API `:4601`, worker, web `next dev` `:4602` |
| Config | `.env` (gitignored) from `.env.example`: `PORT=4601`, `WEB_PORT=4602`, `DB_PORT=5447`, `REDIS_PORT=6399`, `CORS_ORIGIN=http://localhost:4602`, **`AUTH_THROTTLE_LIMIT=1000`** (the default 10 per window would block scripted logins; config, not code), `STORAGE_ROOT=/tmp/e2ef/storage` |
| Isolation | other compose projects, containers and the developer DB untouched; the DB was recreated (`down -v` of this project only) after the `npm test` pass so the journey ran on a pristine seed |
| Demo clock | DTSOLAR is frozen at 20/01/2025 12:45 (#22); new orgs use real time (17/12/2026 in this run) |

## 1. Bootstrap (full list with environment header: `commands.txt`)
| Command | Exit | Duration |
|---|---|---|
| `docker compose -p dtsolar-e2efinal up -d --wait` | 0 | 6 s |
| `npm ci` | 0 | 6 s |
| `npm run db:migrate` / `db:seed` | 0 / 0 | 4 / 4 s |
| `npm run typecheck` / `lint` / `build` | 0 / 0 / 0 | 6 / 4 / 17 s |
| `npm test` (fresh DB) | 0 | 210 s: API 73 suites / 1041 tests, web 73 files / 812 tests, all passed |
| `down -v`, `up --wait`, `db:migrate`, `db:seed` (fresh DB for the journey) | 0 / 0 / 0 / 0 | 0 / 6 / 3 / 3 s |
| `WEB_PORT=4602 npm run dev` (ONE command: build shared, then api + worker + web via concurrently) | running | `/api/v1/health` → `{"status":"ok","db":"up","redis":"up","realtime":"ok"}`, `/login` 200, worker log "worker started" with all queues listening (logs, support, files, maintenance, telemetry, vendor-integrations) |

Script fixes in `scripts/e2e/` (the scripts were written against the MySQL-era UI and ids; no product file touched):
1. `lib.mjs`: output dir from `E2E_OUT` instead of a hard-coded path; entity ids (site/alert/ticket/technician) are read from `/tmp/e2ef/ids.json`, written by the new `ids.mjs` after j3/j5/k1/j7, instead of the literals 159/13/95 in j4, j9, k2, j10, x11, iso (they happened to match this run, but are no longer assumed).
2. `lib.mjs` `resume()` now logs in through the UI: a saved `storageState` no longer restores the session (j2 failed twice on the login page, see `commands.txt`).
3. `lib.mjs` `skipTour()` (called by `login()` and in `dts.mjs` step 1): a first-run product tour ("Bỏ qua" / "Tiếp", 7 steps) overlays the page on a user's first login and blocked clicks. The tour is itself visible in `new-org-02-dashboard-empty.png`.
4. `j7.mjs`: black-boxes the one-time technician password in the page before the screenshot (previously done on the PNG afterwards).
5. `rearm.mjs`: target `#demo-site`; the first `<select>` on `/settings` is now the integration-site select (the first attempt re-armed the wrong site).
6. `audit.mjs`: the tenant-menu text capture and the public-page marker regex fixed (they matched the support widget and missed "Dữ liệu trong bản dùng thử là dữ liệu mô phỏng").
7. Two passwords: `E2E_PASSWORD_PLACEHOLDER` (new orgs, ≥ 8 characters) and `E2E_DTSOLAR_PASSWORD_PLACEHOLDER` (the seed demo password is shorter than the signup minimum).

## 2. Criterion → evidence matrix (issue #12)
| # | Criterion | Result | Evidence / notes |
|---|---|---|---|
| 1 | New-org journey; reload persists at each stage | **PASS** | Browser only, no API shortcut for a journey step. `new-org-01` signup → `-02` empty dashboard (+ tour) → `-03/-04` customer form and after reload → `-05/-06` site with a Huawei (E2E-HW-0001) and a Growatt (E2E-GW-0002) inverter → `-07` day after reload, `-08` previous day (curve on a 200 kW scale), `-09` month after reload, `-10` year after reload (range and date survive reload via `?date=…&range=…`) → `-11/-12` detection and after reload → `-13/-14` analysis and after reload → `-16/-17` ticket and after reload → `-18` technician created (password black-boxed) → `-19/-20` assignment and after reload → `-22/-23/-24` status moves, each followed by a reload → `-25` final dashboard. Ticket events: created, assigned, moi_tao→dang_xu_ly, dang_xu_ly→cho_khach_xac_nhan, cho_khach_xac_nhan→hoan_thanh; alert → `da_xu_ly`. The browser console arrays of j1, j2, j3, j4, j6, k1, k2, j9, j10 are all `[]` (j5, j7, j8, x11 do not print them). Telemetry for the new site is generated by the app on creation (no manual simulate). Cosmetic findings #359, #360 are visible in `-09/-10` and `-08`. |
| 2 | Repeat detection: no duplicate alert; repeat ticket: no duplicate | **PASS** | §3; `duplicates.json`, `reanalysis.json` |
| 3 | Tenant isolation (customers, sites, alerts, tickets, technicians), 404 | **PASS** | §4: 21/21 probes answer 404 (incl. device), `isolation.json` |
| 4 | DTSOLAR 7-step rehearsal, timed, no console errors | **PASS** | §5: 7 steps in the browser, scripted run **38.3 s** (limit 10 min), **0 console errors or warnings** in every step (`dtsolar-run.json`). A human-paced run is untested. |
| 5 | Vietnamese copy, "mô phỏng" marker, vendors visible | **PASS** | §6, `copy-audit.json`, `copy-*.png` |
| 6 | Proof screenshots per step; defects filed as issues | **PASS** | Screenshots in this directory (`new-org-*`, `dtsolar-*`, `copy-*`, `rearm-*`). Defects: #358, #359, #360 (§8); earlier ones all closed. |
| 7 | Fresh-clone bootstrap incl. `npm run dev`; typecheck/lint/test/build green | **PASS** | §1: all green on a fresh clone and fresh DB; `npm run dev` as one command (#156 closed). |
| 8 | Built on core, no core-path change | **PASS** | §7. This run touches no core path. 22/22 PRs merged after #167 that touched a core path carry the `core` label (`core-audit.txt`), including the large PostgreSQL migration #326. |

Count: **PASS 8 · PARTIAL 0 · FAIL 0** (previous run at f642447: PASS 6 · PARTIAL 2 · FAIL 0).

## 3. Duplicates (new org: alert 13 on E2E-GW-0002, ticket 95)
Raw: `duplicates.json` (alert and ticket lists after each step; the first seven rows are transcribed from the console output of j5/j6/k1), `reanalysis.json`.

| Step (via) | Alerts after | Tickets after |
|---|---|---|
| Before detection | 0 | 0 |
| First "Chạy phát hiện" (UI) | 1 (id 13, trung_binh, −18,0 %) | 0 |
| "Phân tích" (UI) | 1 | 0 — analysis v1, thermal_derating, confidence 0,85 |
| Repeat detection ×2 (UI kebab menu), then "Phân tích" again | 1 (id 13, same) | 0 — analysis versions still `[1]` |
| "Tạo phiếu bảo trì" from the alert (UI) | 1 | 1 (id 95, BT-261217-0001) |
| Repeat "Tạo phiếu bảo trì" click (UI) | 1 | 1 (opens ticket 95) |
| `POST /tickets {alertId:13}` ×2 (API) | 1 | 1 — both HTTP 200, id 95 |
| 5 concurrent `POST /tickets {alertId:13}` | 1 | 1 — all 200, id 95 |
| `POST /sites/159/detect` ×3 (`unchanged:1`, `cooldown:true` from the 2nd), then 3 concurrent | 1 | 1 — nothing created or updated |
| Re-analysis: UI ×2 and 3 concurrent `POST /alerts/13/analysis` | 1 | 1 — versions `[1]` throughout (evidence unchanged, no version spam) |
| **After Hoàn thành**: `POST /tickets {alertId:13}` | 1 (`da_xu_ly`) | 1 — **HTTP 409** "Cảnh báo này đã được xử lý" |

## 4. Tenant isolation (org 2 token against org 1 data)
Org 1: customer 127, site 159 (devices 41 Huawei, 42 Growatt), alert 13, ticket 95, technician (user) 13. Org 2 control: own customer 128 and site 160 created with 201. Org 2 list endpoints (`/customers /sites /alerts /tickets /technicians`) contained only org 2's own rows (`/alerts`, `/tickets`, `/technicians` empty); org 1's ticket was still `hoan_thanh` with 1 alert and 1 ticket afterwards. Raw: `isolation.json`.

| # | Entity | Kind | Request (org 2 token) | Expected | Actual | Message |
|---|---|---|---|---|---|---|
| 1 | customer | read | `GET /customers/127` | 404 | 404 | Không tìm thấy khách hàng |
| 2 | customer | write | `PATCH /customers/127 {"name":"x"}` | 404 | 404 | Không tìm thấy khách hàng |
| 3 | customer | reference | `POST /sites {"customerId":"127",…}` | 404 | 404 | Không tìm thấy khách hàng |
| 4 | site | read | `GET /sites/159` | 404 | 404 | Không tìm thấy công trình |
| 5 | site | read | `GET /sites/159/monitoring?range=day` | 404 | 404 | Không tìm thấy công trình |
| 6 | site | reference | `POST /sites/159/detect` | 404 | 404 | Không tìm thấy công trình |
| 7 | site | reference | `POST /sites/159/telemetry/simulate` | 404 | 404 | Không tìm thấy công trình |
| 8 | site | reference | `POST /tickets {"siteId":"159","title":"cross site"}` | 404 | 404 | Không tìm thấy công trình |
| 9 | site | read | `GET /sites/159/monitoring/summary` | 404 | 404 | Không tìm thấy công trình |
| 10 | alert | read | `GET /alerts/13` | 404 | 404 | Không tìm thấy cảnh báo |
| 11 | alert | read | `GET /alerts/13/analyses` | 404 | 404 | Không tìm thấy cảnh báo |
| 12 | alert | reference | `POST /alerts/13/analysis` | 404 | 404 | Không tìm thấy cảnh báo |
| 13 | alert | reference | `POST /tickets {"alertId":"13"}` | 404 | 404 | Không tìm thấy cảnh báo |
| 14 | ticket | read | `GET /tickets/95` | 404 | 404 | Không tìm thấy phiếu bảo trì |
| 15 | ticket | reference | `POST /tickets/95/status {"status":"dang_xu_ly"}` | 404 | 404 | Không tìm thấy phiếu bảo trì |
| 16 | ticket | write | `PATCH /tickets/95 {"notes":"x"}` | 404 | 404 | Không tìm thấy phiếu bảo trì |
| 17 | ticket | read | `GET /files?entityType=ticket&entityId=95` | 404 | 404 | Không tìm thấy đối tượng để đính kèm |
| 18 | technician | read | `GET /technicians/13` | 404 | 404 | Cannot GET /api/v1/technicians/13 |
| 19 | technician | read | `GET /users/13` | 404 | 404 | Không tìm thấy người dùng |
| 20 | technician | reference | `POST /tickets {"siteId":"160","title":"cross assignee","assigneeId":"13"}` | 404 | 404 | Không tìm thấy kỹ thuật viên |
| 21 | device | read | `GET /devices/42` | 404 | 404 | Không tìm thấy thiết bị |

There is no `GET /technicians/:id` route (framework 404), so technician "read" is covered by that, by `GET /users/13`, by the list exclusion, and the reference probe (#20) is the other org's `assigneeId`. Device 42 was confirmed to exist for org 1 (200 with its own token).

## 5. DTSOLAR rehearsal (docs/design/03-demo-script.jpg)
Seeded DB (the new-org journey ran first on the same DB; DTSOLAR data was untouched); DTSOLAR / admin@dtsolar.vn; clock 20/01/2025. Scripted run, waits included; raw `dtsolar-run.json` (per-step seconds and console arrays), `dtsolar-step-5-analysis.txt` (full text of the analysis panel). Screenshots `dtsolar-step-N-*.png`.

| Step | Script text | Screenshot | Time | Console |
|---|---|---|---|---|
| 1 | Đăng nhập tài khoản doanh nghiệp DTSOLAR | `dtsolar-step-1-login`, `-1a-login-form` | 4.5 s | none |
| 2 | Hiển thị tổng quan toàn bộ công trình | `dtsolar-step-2-dashboard` (126 khách hàng, 158 công trình, 86,24 MWp, 405,8 MWh) | 2.0 s | none |
| 3 | Truy cập một công trình và xem dữ liệu vận hành | `-3-long-an-1-operating-data` (top-bar search "Long An 1" → `/sites/1/monitoring`) | 7.1 s | none |
| 4 | Phát hiện sản lượng giảm bất thường | `-4-alert-la1-output-drop` (NM ĐMT Long An 1, Cao, −18,7 %) | 5.8 s | none |
| 5 | Hệ thống phân tích và đề xuất phương án kiểm tra | `-5-analysis-evidence-confidence-plan`: cause (bụi bẩn, INV-02), confidence 86 %, evidence, explanation, 3-step "Khuyến nghị xử lý" | 1.3 s | none |
| 6 | Tạo phiếu bảo trì và phân công kỹ thuật viên | `-6-ticket-and-technician`: BT-250120-0079 (ticket 96) from the alert, technician assigned | 10.8 s | none |
| 7 | Theo dõi quá trình xử lý và hoàn thành công việc | `-7-track-to-completion`: Hoàn thành | 6.9 s | none |
| Total | | | **38.3 s** (limit ≤ 10 min) | 0 errors, 0 warnings |

Limits: the step-5 screenshot is 1440×900, so only the top of the plan is in frame; the whole panel (cause, 86 %, evidence, plan 1–3, both action buttons) is in `dtsolar-step-5-analysis.txt`. The earlier 1440×1500 re-capture (`s5.mjs`) cannot be repeated after the run because the seeded alert is then closed (see #358); `s5.mjs` was not run.

Re-arm probe: the Settings "Công cụ demo" select now lists all 158 sites (#169 fixed; `#demo-site` has the demo site `1|NM ĐMT Long An 1`, last option `119|Xưởng Việt Tiến - CT1`) and has a search box. `rearm-dtsolar-settings.png` shows the toast "Đã tạo lại kịch bản sụt giảm". After a completed run the re-arm changes nothing visible: alert 1 stays `da_xu_ly` and `POST /sites/1/detect` returns `unchanged` (#358, by design per #192 / `docs/deploy.md` "Demo reset"). `/monitoring` search "Long An 1" filters the list (m1).

## 6. Copy, markers, vendors (`copy-audit.json`, `copy-*.png`)
- Copy: `<html lang="vi">` on every audited route (10 DTSOLAR, 10 new-org, 3 public). The non-Vietnamese tokens the audit lists are loanwords (hybrid, model, file, upload, firmware, bridge, demo, measurement, points, Secret, Company ID, App ID) and vendor/product names (SolisCloud, SolaX, LuxPower, GoodWe SEMS); the other ASCII tokens are diacritic-split fragments of Vietnamese words.
- "mô phỏng" (R5 decision: one org-level marker for demo-clock orgs, per-widget badges for the rest): landing and login carry "Dữ liệu trong bản dùng thử là dữ liệu mô phỏng"; the DTSOLAR tenant dropdown shows "Dữ liệu mô phỏng" (`copy-dtsolar-tenant-dropdown`; the new-org dropdown has no such line); DTSOLAR dashboard, customers, projects, alerts-analysis and maintenance carry no per-widget badge (the dashboard has 3 text mentions, e.g. "Dữ liệu sản lượng (mô phỏng): Mẫu gần nhất 20/01/2025"); a non-demo org shows per-widget "mô phỏng" chips (4 KPI cards, chart, donut, alerts on `new-org-25`; KPIs, chart, weather on the monitoring pages) and the site banner "Dữ liệu mô phỏng · Công trình này dùng dữ liệu giám sát mô phỏng cho bản demo…". DTSOLAR `/monitoring`, `/reports`, `/settings` and the site page also use "mô phỏng" chips or banners (these screens have no design reference).
- Vendors: Huawei / Growatt / Deye / Sungrow (and SolisCloud, SolaX, LuxPower, GoodWe) filters and chips on `/projects`, `/monitoring` and the add form; the two-inverter site shows "Inverter: Growatt, Huawei" in its monitoring header (`new-org-07/-08`) and both vendors in `/projects`; the adapter selector lists Huawei (FusionSolar), Growatt (ShinePhone), Deye (Deye Cloud), Sungrow (iSolarCloud), solis, solax, luxpower, goodwe.

## 7. Criterion 8 core audit (`core-audit.txt`)
Core paths: `apps/api/src/core/**`, `apps/api/src/common/**`, `apps/api/src/database/migrations/helpers/**`, `apps/web/src/core/**`, `packages/shared/src/core/**`.
- `git log f642447..67ef435 --name-only` is **not usable as a range**: main's history was re-rooted at `f9d205f` (PR #307, "announce PostgreSQL migration freeze", a parentless commit that contains the whole tree, 889 files, while the PR's own diff is `docs/STATUS.md`), so `f642447` is no longer an ancestor of main. The audit was therefore done per PR: all 116 PRs merged after #167 (`f642447`, 2026-12-10 00:49Z) up to `67ef435`, file lists from `gh pr view --json files` (paginated `gh api pulls/N/files` for PRs with ≥ 100 files; maximum 201 files), labels from gh.
- Result: **22 PRs touch a core path and all 22 carry the `core` label**: #173, #172, #178, #184, #185, #208, #212, #231, #234, #256, #306, #311, #316, #329, #330, #331, #336, #338, #339, #342, #326, #354. One PR carries the label without touching core (#345, harmless). The 26 commits on the current main range (`f9d205f..67ef435`) contain 7 that touch core paths: #354, #326, #339, #336, #330, #329 (all `core`) and the re-rooted #307 (docs-only PR; its core paths are the re-rooting, not an edit).
- #326 (#304, MySQL → PostgreSQL 17 + TimescaleDB, `core` label) is the expected large core change: 201 files, 10 of them in core paths (clock, errors, request context, queue and the DB dialect seams that #311 and #316 prepared).
- This run's own change touches none of the five core paths (CI `core-guard` enforces it).

## 8. Defects
Earlier defects (D1–D9, N1, N2 = #151–#158, #112, #169, #170) are all closed and were not seen again: day chart curve (`new-org-08`), mode/date on reload, multi-vendor header, no console 401 on `/login`, `npm run dev` one command, re-arm list 158 sites, `npm test` green on a fresh DB. #158 (dashboard PR on the partial current day) is closed; `new-org-25` shows the PR line stopping at 16/12 with the partial day "0,0" and no PR point.

NEW in this run (non-blocking, none stops the journey or the 7 steps):
| Issue | Priority | Summary |
|---|---|---|
| #358 | p2 | Settings "Tạo lại kịch bản sụt giảm" does not restart a completed DTSOLAR demo (alert stays `da_xu_ly`, detect `unchanged`; the supported reset is the operator `DEMO_RESET_TOKEN` runbook, so the gap is the copy/toast). |
| #359 | p2 (cosmetic) | Month/year range on site monitoring still shows a day picker labelled "Ngày" and shifts the header layout (`new-org-09/-10`). |
| #360 | p2 (cosmetic) | "Sản lượng hôm nay" KPI shows "1.041,3 k…" at 1440 px (`new-org-08`). |

## 9. Console and server logs
Browser: every script that prints its console array (j1–j4, j6, k1, k2, j9, j10) and all 7 DTSOLAR steps recorded `[]`: no console errors, warnings or page errors. API / worker / web dev log (`npm run dev`): no WARN or ERROR lines. HTTP statuses over the whole run: 762×200, 15×201, 13×204, 401×304 and 25 non-2xx/3xx, all expected: 21×404 (the isolation probes), 2×409 (create on the completed alert; my status-change probe on the completed DTSOLAR ticket for #358), 1×400 (my signup password-length probe), 1×401 on an anonymous `POST /auth/refresh` (not surfaced in the browser console).

## 10. Untested / limits
Human-paced rehearsal timing; technician login with the temporary password; realtime across two tabs; mobile viewport; production deployment (this run is local, PostgreSQL 17 + TimescaleDB 2.32.3); a second DTSOLAR rehearsal on the same DB (one-shot by design, #358); the step-5 full-height screenshot (text captured instead); pixel parity (no longer a goal, #133); decision 7 (sidebar photo licence) is open and not assessed here.

## 11. Redactions, reproducibility and housekeeping
- `new-org-18-technician-created.png`: the one-time temporary password is black-boxed. Org codes and e-mails are throw-away test values. No password, token or JWT is in any committed JSON/txt/md (scan before commit: `password|accessToken|Bearer|eyJ|demo123`); test passwords in `scripts/e2e/*` are replaced by `E2E_PASSWORD_PLACEHOLDER` / `E2E_DTSOLAR_PASSWORD_PLACEHOLDER`.
- Scripts: `scripts/e2e/` (README with run order and substitution). Commands, exit codes and durations: `commands.txt`.
- Regenerated this run: all `new-org-*`, `dtsolar-*`, `copy-*` screenshots, `duplicates.json`, `isolation.json`, `dtsolar-run.json`, `reanalysis.json`, `copy-audit.json`, `commands.txt`. New: `rearm-dtsolar-settings.png`, `dtsolar-step-5-analysis.txt`, `core-audit.txt`, `copy-neworg-sites-162-monitoring.png`.
- Deleted (no longer correspond to anything): `copy-neworg-sites-159-monitoring.png` and `copy-neworg-sites-161-monitoring.png` (MySQL-era ids; replaced by `-162-`, the site of this run's audit org).

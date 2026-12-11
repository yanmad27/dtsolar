# Parity proofs (design vs app)

`shoot.mjs` captures the six design screens from a running app and writes, per screen:

- `docs/design/proof/app/<screen>.png` – raw capture, 1448×1000.
- `docs/design/proof/parity-<screen>.png` – 2896×1086 side by side: design (1448×1086) on the left; the app capture on the right, bottom-aligned under an 86 px `#888` strip (the design includes browser chrome, the app capture does not).

Screens: `dashboard`, `projects-add`, `alerts-analysis`, `customers`, `maintenance`, `site-monitoring`.

## Capture settings
- Browser: Playwright's own Chromium (headless, Chrome for Testing **159.0.8154.6**, revision 1255, macOS arm64), the revision that `playwright-core` **1.65.2** pins. `playwright-core` ships no browser: install it with `npx playwright-core@1.65.2 install chromium` (cached under `~/Library/Caches/ms-playwright` on macOS, `~/.cache/ms-playwright` on Linux; on Linux add `--with-deps` for system libraries). Override with `BROWSER_PATH=/path/to/chrome` or `BROWSER_CHANNEL=chrome` (system Chrome; the script logs the browser version, and pixels may differ from the pinned build).
- Node: version from `.nvmrc` (26; run with 26.10.0). Neither playwright-core nor the browser is in `package.json`.
- Every screen asserts its state before a file is written (range text, form values, selected row + panel, drawer ticket, 12:00 tooltip values); a mismatch throws and no proof is written for that screen.
- Viewport 1448×1000, DPR 1, locale `vi-VN`, timezone `Asia/Ho_Chi_Minh`, `reducedMotion: reduce`.
- Before each capture: `document.fonts.ready`, network idle, +1.5 s; CSS injected only into the capture page disables animations/transitions/caret and hides the Next dev indicator (`nextjs-portal`). Mouse parked at (0,0) except on site-monitoring.
- Login via UI: organization `DTSOLAR`, `admin@dtsolar.vn` / `demo123` (demo seed values), pristine seed.
- Demo date: **20/01/2025 12:45 Asia/Ho_Chi_Minh**. DTSOLAR has `organizations.demo_now` (seed step `10-org-clock`, `DEMO_NOW` in `dtsolar-fixture.ts`); the API returns it as `orgNow` on `GET /auth/me` and the web uses it, so "today", the 7-day range (14/01–20/01/2025) and the project date default (20/01/2025) come from the seed, not the machine clock.

## Setup (own compose project; never touch other projects or `npm run db:down`)
```
npm i --prefix /tmp/pwtool playwright-core@1.65.2 && npx playwright-core@1.65.2 install chromium   # once; or set PW_NODE_MODULES to any node_modules containing playwright-core
npm install
cp .env.example .env   # then set PORT=3801, DB_PORT=3318, REDIS_PORT=6388, CORS_ORIGIN=http://localhost:3802,
                       # AUTH_THROTTLE_LIMIT=1000, AUTH_REFRESH_THROTTLE_LIMIT=1000, STORAGE_ROOT=/tmp/dtsolar-parfinal-storage, QUEUE_PREFIX=dtsolar-parfinal
DB_PORT=3318 REDIS_PORT=6388 docker compose -p dtsolar-parfinal up -d --wait
npm run db:migrate && npm run db:seed
(cd apps/api && node dist/main.js) &                                         # :3801
(cd apps/web && API_ORIGIN=http://localhost:3801 npx next dev -p 3802) &     # :3802
```
Teardown: `docker compose -p dtsolar-parfinal down -v` and kill only your own api/web PIDs.

## Run
```
BASE_URL=http://localhost:3802 API_URL=http://localhost:3801 node scripts/parity/shoot.mjs          # all six
BASE_URL=http://localhost:3802 API_URL=http://localhost:3801 node scripts/parity/shoot.mjs customers # one
```
Reproducibility: repeated full runs gave identical pixels for all six; PNG bytes were identical for 4/6 (maintenance and projects-add re-encode differently, 0 differing pixels).

## Per-screen state
| Screen | URL | State | Design file |
|---|---|---|---|
| dashboard | `/dashboard` | default; range 7 ngày qua (14/01–20/01/2025) | 07-dashboard.png |
| projects-add | `/projects/add` | filled: name `NM ĐMT Long An 2`; customer `Công ty CP Năng Lượng Long An` (picked from the combobox); address `Xã Tân Lập, Huyện Thủ Thừa, Tỉnh Long An`; capacity `1.000,00`; note `Công trình giai đoạn 1, sử dụng inverter Huawei SUN2000-100KTL-M1.`; type/date/brand/count/connection/adapter are the form defaults (Điện mặt trời áp mái, 20/01/2025, Huawei, 10, Đã kết nối, Huawei FusionSolar); focus blurred | 01-projects-add.png |
| alerts-analysis | `/alerts-analysis` | default filters (7 ngày qua), first row selected (20/01/2025 09:24, NM ĐMT Long An 1, Cao) so the analysis panel shows it | 02-alerts-analysis.png |
| customers | `/customers` | first row selected (Công ty CP ABC Solar), detail panel open; page 1, 10/trang | 04-customers.png |
| maintenance | `/maintenance` | Kanban; drawer open on ticket `BT-250116-0043` (click the card) | 05-maintenance-kanban.png |
| site-monitoring | `/sites/<id>/monitoring`, id looked up by name `NM ĐMT Long An 1` via the API (id 1 on a pristine seed) | day view 20/01/2025; mouse hovering the 12:00 chart point (tooltip 12:00 / 61,2 MWp / PR 78,4 %) | 06-site-monitoring.png |

Known: the app capture is 1000 px tall while the design is 1086 − 86 = 1000 below the browser chrome, so pages align at the bottom. The map on projects-add loads OpenStreetMap tiles (needs network).

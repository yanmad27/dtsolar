# helio-hub — DT ENERGY AI

Vietnamese web app for a solar EPC/O&M company (tenant **DTSOLAR**), built for the HT Techfest hackathon final demo.
Non-goals: pixel-perfect UI, real FusionSolar integration, real LLM, production auth, deployment.

## North star: the 7-step demo
1. Log in as enterprise account DTSOLAR
2. Overview of all managed plants (`/dashboard`)
3. Open a plant and see operating data (`/sites/long-an-1/monitoring`)
4. Detect an abnormal output drop (alert `alert-la1-output-drop`)
5. System analyses and proposes an inspection plan (`/alerts-analysis`, AI root cause)
6. Create a maintenance ticket and assign a technician (`/maintenance`)
7. Track progress to completion (kanban: Mới tạo → Đang xử lý → Chờ khách xác nhận → Hoàn thành)

Every change should keep this path working end to end. Script image: `docs/design/03-demo-script.jpg`.

## Stack
npm workspaces monorepo (decision record: `docs/stack.md`).
- `packages/domain` (`@helio/domain`): TS types, deterministic seed data, `RootCauseAnalyzer` interface + `StubRootCauseAnalyzer`.
- `apps/api` (`@helio/api`): Fastify 5 + TS, `tsx watch`, port 3001, in-memory data, mock bearer auth, routes under `/api`.
- `apps/web` (`@helio/web`): Vite + React 19 + TS + Tailwind v4 + React Router + TanStack Query + Recharts + lucide-react, port 5173, Vite proxy `/api` → 3001.

## Layout
```
packages/domain/        shared types + seed + analyzer
apps/api/               Fastify server
apps/web/src/app/       shell (sidebar/topbar), router, auth
apps/web/src/pages/<section>/   one folder per screen
apps/web/src/api/       fetch client + TanStack Query hooks
apps/web/src/components/ shared UI
docs/                   product-spec.md, stack.md, STATUS.md, design/ (screenshots)
```

## Commands
`npm install` · `npm run dev` (api + web via concurrently) · `npm run lint` · `npm run typecheck` · `npm test` (Vitest) · `npm run build`

Web: http://localhost:5173 · API: http://localhost:3001/api/health

## Demo login
Tenant `DTSOLAR`, `admin@dtsolar.vn` / `demo123` (demo values, not secrets).
Key seed: plant slug `long-an-1` "NM ĐMT Long An 1"; alert `alert-la1-output-drop`.

## API (`/api`)
`POST /auth/login`, `GET /me`, `/dashboard`, `/customers`, `/plants`, `/plants/:slug`, `/plants/:slug/timeseries`, `/alerts`, `POST /alerts/:id/analysis`, `/tickets`, `/technicians`, `/health`. Authenticated routes need `Authorization: Bearer <token>`. (Exact payload shapes: read `@helio/domain` — verify.)

## Routes
`/login`, `/dashboard`, `/customers`, `/projects`, `/projects/add`, `/monitoring`, `/sites/:siteId/monitoring`, `/alerts-analysis`, `/maintenance`, `/reports`, `/settings`.
Sidebar (Vietnamese): Tổng quan, Khách hàng, Công trình, Giám sát, Cảnh báo, Bảo trì, Báo cáo, Cài đặt.

## Conventions
- **All UI copy is Vietnamese** (labels, empty states, errors). Dates `dd/MM/yyyy`, numbers vi-VN (`1.000,00`, `86,24 MWp`). Code, identifiers, commits in English.
- **Domain types live only in `@helio/domain`.** Never redefine them in api or web; import them.
- **Data only via the API + query hooks** in `apps/web/src/api/`. No hard-coded data or direct `fetch` inside pages/components.
- **AI stays behind `RootCauseAnalyzer`.** No LLM calls in routes/UI; swap the implementation later.
- Seed data is deterministic (no `Math.random`/`Date.now` in seeds) so the demo is reproducible.
- **Add a screen** = page under `src/pages/<section>/` + route in the router + sidebar entry (if top-level) + query hook in `src/api/`.
- Ticket statuses (stable ids → label): `moi_tao` Mới tạo, `dang_xu_ly` Đang xử lý, `cho_khach_xac_nhan` Chờ khách xác nhận, `hoan_thanh` Hoàn thành.
- Visual language: dark-blue sidebar, green primary (`#16a34a`-ish), white cards, severity chips Cao (red) / Trung bình (orange) / Thấp (blue). Match the screenshots loosely.
- Keep it simple: hackathon scope, no over-engineering. Run `npm run typecheck && npm run lint` before committing.

## Where things are
- Design screenshots: `docs/design/` (01 projects-add, 02 alerts-analysis, 03 demo script, 04 customers, 05 maintenance kanban, 06 site monitoring, 07 dashboard)
- Per-screen spec: `docs/product-spec.md` · Stack decisions: `docs/stack.md` · Status / next work: `docs/STATUS.md`

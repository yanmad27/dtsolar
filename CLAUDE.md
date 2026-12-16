# dtsolar — DT ENERGY AI

Vietnamese multi-tenant web app for a solar EPC/O&M company (first tenant **DTSOLAR**), built demo-first and grown into a real SaaS.
Official stack (set by the product owner): **Next.js/React · NestJS + TypeORM + MySQL 8 · Redis + BullMQ · socket.io · JWT + RBAC · PM2 + Nginx**. Binding API contract: `docs/api-contract.md` (read it before touching auth, tenancy, IDs, errors). Decision record: `docs/stack.md`.
Current scope: root-cause AI remains rule-based behind an interface; support chat/bug summaries have a configurable OpenAI-compatible provider. Initial native Deye/Solis snapshot adapters exist; other vendor cloud adapters (including FusionSolar) remain pending. See README.md and docs/integrations/implementation.md for the distinction between native polling and bridge ingestion.

## North star: the demo flow
Landing `/` → company signup + login → create customer → add site (capacity, inverter brand, serial; vendor connector) → site monitoring day/month/year charts → alert (`alert-la1-output-drop`) → AI root-cause analysis (evidence + confidence) → maintenance ticket + technician → track to completion (Mới tạo → Đang xử lý → Chờ khách xác nhận → Hoàn thành). Keep it working end to end. Script image: `docs/design/03-demo-script.jpg`. Progress and next steps: `docs/STATUS.md`.

## Layout
```
apps/api/        NestJS 11 + TypeORM 0.3 (mysql2); src/main.ts, src/worker.ts (BullMQ worker)
  src/{auth,users,organizations,ai,health,common,config}   current modules
  src/database/{entities,migrations,seeds,data-source.ts}
apps/web/        Next.js 15 App Router (:3000)
  src/app/ (landing, login, (app)/<section>/page.tsx)  src/lib/api (client, auth, hooks)  src/components
packages/shared/ @dt/shared: DTO types, enums, permission codes, Vietnamese labels (compiled to dist)
deploy/nginx/  ecosystem.config.cjs  docker-compose.yml (mysql:8, redis:7)  docs/
```
Target backend layout for NEW modules: `src/modules/{auth,users,organizations,customers,leads,surveys,quotations,projects,sites,inventory,documents,devices,connectors,monitoring,alerts,tickets,maintenance,reports,ai}` + `common/`, `database/{entities,migrations,seeds}`, `config/`. Existing modules stay where they are until touched.
Domain chain: Organization → Customer → Survey → Quotation → Contract → Project → (Site, BOM, stock reservation, asset/serial, documents) → Device → Telemetry → Alert → Ticket.

## Commands (repo root)
`npm install` · `cp .env.example .env` · `npm run db:up` (MySQL+Redis) · `npm run db:migrate` · `npm run db:seed` · `npm run dev` (api :3001 + worker + web :3000) · `npm run build` · `npm run lint` · `npm run typecheck` · `npm test` (API e2e needs `db:up`).
Schema work in `apps/api`: `npm run migration:generate` / `migration:run` / `migration:revert`. Health: http://localhost:3001/api/v1/health.
Demo login: organization `DTSOLAR`, `admin@dtsolar.vn` / `demo123` (demo values, seed only).

## Backend conventions
- API prefix `/api/v1`. IDs are BIGINT UNSIGNED in DB, **decimal strings** in DTOs. Errors `{statusCode, error, message, details?}`.
- Tables snake_case, entities PascalCase, props camelCase. PK BIGINT UNSIGNED AUTO_INCREMENT. Business entities extend `TenantEntity` (organizationId, createdBy, updatedBy, createdAt, updatedAt, deletedAt). MySQL 8 InnoDB, utf8mb4, UTC.
- `synchronize: false`. Migrations are the only schema truth; seeds are idempotent. Tenant indexes start with `organization_id`; telemetry indexes `(device_id, recorded_at)`, `(site_id, recorded_at)`, `(organization_id, recorded_at)`.
- `organizationId` comes ONLY from the verified JWT; cross-tenant access → 404. Protect routes with `@RequirePermissions(...)`.
- DTO/enum/permission types shared with the web live in `@dt/shared`; never redefine them in api or web.
- Background work: BullMQ queue + separate worker process. Realtime: socket.io. Files: local storage outside the source tree, `files` metadata table, download only via `GET /api/v1/files/:id/download` (JWT + permission + org check).
- Files: `entityType`/`entityId` are unverified; any module linking files to entities MUST check the entity belongs to the caller's org. Global guards assume HTTP: socket message handlers need `ctx.getType()` handling first.
- **AI stays behind the `RootCauseAnalyzer` interface** (stub now). No LLM calls in controllers/UI.
- Business modules are MySQL-backed (`src/demo` has been removed). Simulator data and vendor snapshots are isolated; never run the simulator on a vendor site or present bridge ingestion as a native vendor cloud adapter.

## Web conventions
- **All UI copy is Vietnamese.** Dates `dd/MM/yyyy`, numbers vi-VN (`1.000,00`, `86,24 MWp`). Code, identifiers, commits in English.
- Data only through `src/lib/api` (client with in-memory access token, single-flight refresh; TanStack Query hooks). No `fetch` or hard-coded data in pages/components; file downloads use authenticated fetch → blob.
- Add a screen = `src/app/(app)/<section>/page.tsx` + sidebar entry in `components/Shell.tsx` + hook in `src/lib/api/hooks.ts`.
- Routes: `/`, `/login`, `/dashboard`, `/customers`, `/projects`, `/projects/add`, `/monitoring`, `/sites/[siteId]/monitoring`, `/alerts-analysis`, `/maintenance`, `/reports`, `/settings`. Sidebar: Tổng quan, Khách hàng, Công trình, Giám sát, Cảnh báo, Bảo trì, Báo cáo, Cài đặt.
- Ticket statuses (id → label): `moi_tao` Mới tạo, `dang_xu_ly` Đang xử lý, `cho_khach_xac_nhan` Chờ khách xác nhận, `hoan_thanh` Hoàn thành.
- Visual language: navy sidebar `#112238` (measured on `docs/design/07-dashboard.png`; flat, not green, divider `#1c2c42`) with a solar illustration at the bottom, active nav item = green gradient pill (`#1b7f35`→`#168036`, darkened from the design for ≥4.5:1 white text) with bold white text, near-white page `#fcfdfe`, green primary (~`#16a34a`) for buttons, active pager `#0a8723`, white cards (14px radius, `#eaedf1` border, soft shadow), DataTable header band `#eef2f3`, severity chips Cao (red) / Trung bình (orange) / Thấp (blue).

## Issue workflow (all work, agents included)
1. Pick an issue: `gh issue list --milestone "TECHFEST demo"`, `gh issue view <n>`. Add label `status:in-progress`.
2. One issue → one branch `issue-<n>-<slug>` from latest `main`. No direct pushes to `main`.
3. Commit (English, conventional), push the branch, open a PR from `.github/pull_request_template.md` with `Closes #<n>`.
4. CI green (`gh pr checks <pr> --watch`) and review done → `gh pr merge <pr> --squash --delete-branch`.
5. Progress, decisions and known limits go in issue/PR comments. Longer version: `docs/CONTRIBUTING.md`.

### Core vs features
Core paths: `apps/api/src/core/**`, `apps/api/src/common/**`, `apps/api/src/database/migrations/helpers/**`, `apps/web/src/core/**`, `packages/shared/src/core/**` (CODEOWNERS-protected). Feature issues use core, never modify it. If core lacks something, open a separate issue labelled `core` and land it first. CI `core-guard` fails a PR touching core without the `core` label. Core APIs: `docs/backend-core.md`, `docs/ui-core.md` (written by core issues).

## Product positioning (rules for building screens)
Tagline: "Một nền tảng – Quản lý toàn bộ vòng đời công trình điện mặt trời." Brand: "Khởi nguồn từ thực tiễn – Đổi mới bằng công nghệ – Phát triển vì tương lai xanh." Detail: `docs/product-spec.md`.
- Three pillars to keep visible: (1) end-to-end project data across the lifecycle (tư vấn→khảo sát→báo giá→lắp đặt→vận hành→bảo trì; keep room for a lifecycle stage on site/project), (2) multi-vendor inverter integration behind a connector interface (never Huawei-only; vendor shown in UI), (3) AI moving O&M from reactive to proactive, with explainable root cause: evidence + confidence, not a label.
- Show impact metrics (sites managed, platforms replaced, staff time saved, incidents detected, cost saved); the data model must let real DTSOLAR numbers replace mocks.
- Mark simulated data in the UI as "mô phỏng".
- Demo-first: a working live demo beats breadth. Keep it simple; run `npm run typecheck && npm run lint` before committing.

## Where things are
`docs/api-contract.md` (contract + known limits) · `docs/stack.md` (decisions, deploy) · `docs/product-spec.md` (per-screen spec) · `docs/STATUS.md` (status, next work) · `docs/backup.md` · `docs/design/` (01 projects-add, 02 alerts-analysis, 03 demo script, 04 customers, 05 maintenance kanban, 06 site monitoring, 07 dashboard).
Agent working rules (read before starting work): `docs/WORKSPACE_PROTOCOL.md`.

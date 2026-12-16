# Workspace protocol for coding agents (Lead and Peers)

Read this before starting work in this repo. It adds repo-specific working rules on top of [`CLAUDE.md`](../CLAUDE.md) and [`CONTRIBUTING.md`](CONTRIBUTING.md); it does not replace or override them. If anything here conflicts with those files, they win.

**Authority.** This file grants no authority. External actions (push, PR, merge, issue creation or labels, deploy, production changes) happen only when your own instruction grants that authority. Without it, stop at a local commit or a reported candidate; the human-authorized process is the "Issue workflow" in `CLAUDE.md` and `docs/CONTRIBUTING.md`.

## 1. Required reading map

Read the first item of your area before writing code; the rest as needed.

| Area | Read first |
|---|---|
| Auth, tenancy, IDs, errors | `docs/api-contract.md` (the `Auth:` block near the top, plus the "Known limits" and "List endpoints & errors" sections; find sections with `grep -n '^## '`), `packages/shared/src/features/auth.ts`, `packages/shared/src/core/{errors,permissions,pagination}.ts`, `apps/api/src/auth/`, `apps/api/src/core/{request-context,tenant.entity,tenant-crud.service,owned-query,errors}.ts` |
| Adding a backend module / permissions | `docs/backend-core.md` ("How to add a feature module", "Permissions without editing core"), an existing module in `apps/api/src/modules/` (for example `customers/`), `packages/shared/src/features/base-permissions.ts` |
| DB schema, migrations, seeds | `apps/api/src/database/{entities,migrations,seeds}`, `apps/api/src/database/data-source.ts`, `apps/api/src/database/migrations/helpers/permissions.ts` (core), the schema conventions in `docs/api-contract.md` |
| Telemetry, monitoring | `docs/api-contract.md` "Telemetry & monitoring", `docs/demo-flow-plan.md` (simulation scenario, D5 detection window), `apps/api/src/modules/{telemetry,monitoring}/`, `packages/shared/src/features/monitoring.ts` |
| Connectors, vendor integrations | `docs/integrations/implementation.md` (Vietnamese), `docs/integrations/inverter-api-research.md`, `docs/api-contract.md` "Vendor integrations", `apps/api/src/modules/{connectors,integrations}/`, `packages/shared/src/features/integrations.ts`, `apps/web/src/lib/api/integrations-hooks.ts` |
| AI root cause | `apps/api/src/ai/root-cause-analyzer.ts` (the interface), `rule-based-root-cause-analyzer.ts`, `docs/api-contract.md` "Alerts & analysis", `apps/api/src/modules/alerts/`, `packages/shared/src/features/alerts.ts` |
| Web screens / UI | `docs/product-spec.md` (per-screen spec), `docs/ui-core.md`, `apps/web/src/core/` (primitives, `format.ts`, `date.ts`), `apps/web/src/lib/api/{client,hooks}.ts`, `apps/web/src/components/Shell.tsx`, `apps/web/src/app/(app)/<section>/page.tsx`. Design images: `docs/design/01-projects-add.png`, `02-alerts-analysis.png`, `03-demo-script.jpg`, `04-customers.png`, `05-maintenance-kanban.png`, `06-site-monitoring.png`, `07-dashboard.png`; earlier UI proof is in `docs/design/proof/` |
| Core paths | `docs/backend-core.md`, `docs/ui-core.md`, `docs/CONTRIBUTING.md` "Core vs features", `.github/CODEOWNERS`, `.github/workflows/core-guard.yml`, `tools/eslint-core-boundary.js` |
| Files / attachments | `apps/api/src/core/file-links.ts`, `apps/api/src/modules/files/`, `packages/shared/src/core/files.ts`, `docs/api-contract.md` "Files" |
| Realtime, background jobs | `docs/api-contract.md` "Realtime" and "Background jobs", `apps/api/src/core/{queue,realtime}.ts`, `apps/api/src/worker.ts`, `apps/api/src/queue/`, `apps/api/src/realtime/` |
| Deploy, backup, demo reset | `docs/deploy.md`, `docs/stack.md`, `docs/backup.md`, `ecosystem.config.cjs`, `docker-compose.yml`, `.env.example` |
| Current state and known limits | `docs/STATUS.md` (read "Current handoff", "Known limits", "Next work"), `README.md` |

## 2. Start-of-work checklist

1. Read the issue (`gh issue view <n>`) if you were given one, then `docs/STATUS.md`. Do not rely on the older sections of STATUS.md where the "Current handoff" section says otherwise.
2. Find the existing pattern before writing new code. Look in `apps/api/src/modules/` for a module of the same shape, `apps/api/src/core/` for helpers (tenant CRUD, pagination, owned queries, file links, queue, realtime), `apps/web/src/core/` and `apps/web/src/components/` for UI, `apps/web/src/lib/api/hooks.ts` for data hooks, and `packages/shared/src/features/` for DTO/enum types. Reuse; do not duplicate.
3. Confirm your write scope in writing (the files or dirs you may touch). If you need to go outside it, or change a shared contract (`docs/api-contract.md`, `@dt/shared` types, migrations), stop and ask whoever gave you the task.
4. Confirm whether you touch core paths: `apps/api/src/core/**`, `apps/api/src/common/**`, `apps/api/src/database/migrations/helpers/**`, `apps/web/src/core/**`, `packages/shared/src/core/**`. Feature work must not modify them. A PR touching core fails CI `core-guard` unless it carries the `core` label, and core changes belong in a separate `core` issue landed first. `npm run lint` also enforces import boundaries for files inside core.
5. Check the worktree state (`git status`) and leave unrelated changes alone. Several worktrees may share one Redis; see "Shared Redis, several worktrees" in `docs/CONTRIBUTING.md`.

## 3. Scope discipline

- One issue → one branch (`issue-<n>-<slug>` from latest `main`) → one PR. No direct pushes to `main`.
- No drive-by refactors, formatting sweeps, unrequested features or dependency changes (`package.json` / lockfile edits need to be in the task).
- DTO, enum and permission types shared with the web live only in `@dt/shared` (`packages/shared/src`); never redefine them in `apps/api` or `apps/web`. The web consumes `@dt/shared` through its built `dist`, so rebuild it (the root scripts do) before checking the web.
- Existing modules stay where they are unless the task touches them; new backend modules follow the target layout in `CLAUDE.md`.
- Never break the north-star demo flow (`CLAUDE.md` "North star", `docs/demo-flow-plan.md`, `docs/design/03-demo-script.jpg`).
- Do not commit secrets, `.env` files or vendor credentials. Do not stage files you did not change.

## 4. What a Lead must put in a Peer brief for this repo

Name the relevant docs from section 1, the write scope, and the invariants below (the full text is in `CLAUDE.md`; state them so the Peer cannot miss them):

- `organizationId` comes only from the verified JWT; cross-tenant access → 404; every cross-entity reference in a request (customerId, siteId, deviceId, alertId, assigneeId) is checked against the caller's org, and tested.
- IDs are BIGINT (identity) in the DB and decimal strings in DTOs. Errors are `{statusCode, error, message, details?}`.
- All UI copy is Vietnamese; dates `dd/MM/yyyy`; numbers vi-VN (`1.000,00`, `86,24 MWp`). Use the helpers in `apps/web/src/core/format.ts` and `date.ts`. Code, identifiers and commits are English.
- Schema changes only through migrations (`synchronize: false`); seeds are idempotent; tenant indexes start with `organization_id`.
- Simulated or estimated data is marked "mô phỏng". The simulator and vendor data are isolated: never run the simulator on a vendor site, and never present bridge ingestion as a native vendor cloud adapter (see `docs/integrations/implementation.md`).
- AI stays behind the `RootCauseAnalyzer` interface (`apps/api/src/ai/root-cause-analyzer.ts`); no LLM calls in controllers or UI.
- Core vs feature: whether core paths may be touched, and the `core` label rule.
- Anything that links files to entities must verify the entity belongs to the caller's org (`apps/api/src/core/file-links.ts`). Socket message handlers need `ctx.getType()` handling because global guards assume HTTP.
- Web data only through `apps/web/src/lib/api`; no `fetch` or hard-coded data in pages.
- Which external actions, if any, the Peer may take (branch/commit only, or also push/PR). Default: local commit only.
- The verification gates from section 5 that apply, and the acceptance evidence expected.

## 5. Verification gates by change type

Scripts below exist in the root and workspace `package.json` files. Run from the repo root unless noted.

| Change | Required |
|---|---|
| Any code change | `npm run typecheck && npm run lint` (root `lint` is `eslint . && node tools/lint-fixtures/check-boundaries.mjs`; `typecheck` builds `@dt/shared` first) |
| API (`apps/api`) | `npm run db:up`, `npm run db:migrate`, then `npm test` (root `test` builds `@dt/shared`, then runs `@dt/api` jest `--runInBand` and `@dt/web` vitest; API e2e specs are in `apps/api/test/` and need PostgreSQL and Redis from `db:up`) |
| Web (`apps/web`) | `npm test` covers vitest; plus the real UI proof below |
| `@dt/shared` | `npm run typecheck` (builds and typechecks shared, api and web), then `npm test` |
| Schema (entities or migrations) | Generate with `npm run migration:generate -w @dt/api` (name the file and review the SQL), then prove it runs and reverts: `npm run db:migrate`, `npm run migration:revert -w @dt/api`, `npm run db:migrate` again (all three scripts exist: `db:migrate` at the root; `migration:run`, `migration:revert`, `migration:generate` in `apps/api`). A migration that adds a permission also updates existing roles for all orgs (see the "Permissions" bullet in `docs/demo-flow-plan.md`) |
| Screens / UI | Run the app (`npm run db:up && npm run db:migrate && npm run db:seed && npm run dev`, web `:3000`, API `:3001`), log in with the demo org from `CLAUDE.md`, and check the screen in a browser against its `docs/design/*` image: Vietnamese copy, `dd/MM/yyyy` dates, vi-VN numbers, "mô phỏng" labels, empty and error states, no console errors. Tests passing is not UI proof. Put screenshots in the PR (UI changes only) |
| Touches the north-star path (signup/login, customers, sites, monitoring, alerts, AI analysis, tickets) | Demo-flow smoke check: walk the flow in `CLAUDE.md` "North star" (also the "Final acceptance" bullet in `docs/demo-flow-plan.md`) end to end in the running app, from the demo org and, where the change is tenant-related, from a freshly signed-up org. `npm run demo:reset -w @dt/api` restores the seeded demo orgs, but it does nothing unless `DEMO_RESET_TOKEN` is set, and each token value works once, so it needs a fresh value (see "Demo reset" in `docs/deploy.md`). It deletes demo-org rows; use it only on a local database |
| Anything before a PR | `npm run build` as well (the PR template lists lint, typecheck, test and build). Do not set `NODE_ENV` for the build (`docs/CONTRIBUTING.md`) |

Docs-only changes need no build or test run, but every path, script and route you name must exist.
CI (`.github/workflows/ci.yml`) runs lint, typecheck, `db:migrate`, test and build against timescale/timescaledb:2.32.3-pg17 and redis:7; local runs should mirror it.

## 6. Handoff

- Report what you ran and the actual results (commands, pass/fail, environment such as local PostgreSQL/Redis), what you did not test, remaining limits, and any decision you made. In a PR this goes under the template's "Verification" and "Known limits / follow-ups" sections; otherwise in the issue/PR comment or your report to whoever assigned the work (per `CLAUDE.md`: progress, decisions and known limits go in issue/PR comments).
- State plainly anything simulated ("mô phỏng"), skipped, or left for a follow-up issue.
- Update `docs/STATUS.md` when the change alters what its readers rely on: delivered scope, known limits, open risks or decisions, next work, deploy or operational behaviour, or the demo flow. Add to the "Current handoff" section, dated. Do not rewrite the historical sections. Behaviour changes to the API contract go in `docs/api-contract.md` in the same PR (it is Lead-owned; change it only when the task covers it). Pure refactors and small fixes that change none of these need no STATUS.md edit.
- Do not perform pushes, PRs, merges, issue labels or deploys unless your instruction grants them; report the local branch and commit instead.

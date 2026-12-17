# Contributing (issue → branch → PR → CI → squash-merge)

- Branch: `issue-<n>-<slug>` from latest `main`; one issue per branch/PR. Never push to `main`.
- Commits: English, conventional (`feat(api): …`, `fix(web): …`, `docs: …`, `chore: …`).
- PR: use the template, start with `Closes #<n>`, fill Verification with commands + results; screenshots for UI.
- Merge: CI green + review, then `gh pr merge <pr> --squash --delete-branch`.
- Core (`apps/api/src/core`, `apps/api/src/common`, `apps/api/src/database/migrations/helpers`, `apps/web/src/core`, `packages/shared/src/core`): changed only by issues/PRs labelled `core`; features never touch it.

## PostgreSQL migration (#304)
While #304 is in progress, its sub-PRs target the integration branch `issue-304-postgres` (not `main`) and say `Refs #304`; only the final PR targets `main` and uses `Closes #304` (this exception ends when #304 merges); see the ADR in `docs/stack.md` and the freeze list in `docs/STATUS.md`.

## Run CI checks locally
```
cp .env.example .env && npm run db:up
npm ci && npm run lint && npm run typecheck && npm run db:migrate && npm test && npm run build
```
Do not set `NODE_ENV` for `npm run build` (Next.js breaks on non-standard values). CI mirrors this against the timescale/timescaledb:2.32.3-pg17 and redis:7 service containers.

## Browser e2e (Playwright, #20)
One smoke spec (`apps/web/e2e/smoke.spec.ts`: login → dashboard → customers) with config `apps/web/playwright.config.ts`. It is **not** part of `npm test` (vitest only includes `src/**/*.test.*`) and needs a browser, so it stays opt-in; CI wiring is a follow-up.
```
npm run db:up && npm run db:migrate && npm run db:seed   # also builds apps/api/dist, which the config starts
npx playwright install chromium                          # one-time per machine, never run by scripts
npm run e2e                                              # headless; starts API (dist) + web (next dev) unless already listening
```
- Env: `E2E_API_PORT` (3001), `E2E_WEB_PORT` (3000), `E2E_BASE_URL` (`http://localhost:$E2E_WEB_PORT`; the single web-origin source: the web server port and the API CORS origin are derived from it), `E2E_NO_WEBSERVER=1` (use an already running stack), `E2E_ORG`/`E2E_EMAIL`/`E2E_PASSWORD` (seed demo login DTSOLAR / admin@dtsolar.vn / demo123). With `CI` set: 2 retries and no server reuse. Example for another checkout: `E2E_API_PORT=4601 E2E_WEB_PORT=4602 npm run e2e`.
- Output: screenshots `docs/design/proof/e2e-smoke-*.png` (committed, overwritten each run); traces and the HTML report in `apps/web/test-results/` and `apps/web/playwright-report/` (gitignored).
- Typecheck: `npm run typecheck -w @dt/web` also checks `apps/web/e2e` via `e2e/tsconfig.json`. The older `scripts/e2e/*.mjs` remain as evidence tooling.

## Core vs features: how it is enforced
- **Lint (`npm run lint`)**: deny-by-default. A file in a core path may import only other core paths, Node built-ins and npm packages, `@dt/shared` (public entry only) and a short file-level infrastructure allowlist (`ALLOWLIST` in `tools/eslint-core-boundary.js`, each entry commented). Everything else is an error: feature dirs, new directories, cross-workspace relative imports, `@/` or `src/` paths that resolve outside core, and computed dynamic `import()`/`require()` (use string literals). Features may import core freely. `tools/lint-fixtures/check-boundaries.mjs` (run by `npm run lint`) proves violations are flagged, legal imports pass, and parse errors never count as clean. Extending the allowlist is a core change: open a `core` issue first.
- **CI `core-guard`**: a PR touching a core path fails unless it carries the `core` label.
- **CODEOWNERS**: core paths request the owner's review (blocking it needs branch protection, a repo setting).
- **Core lacks something?** Do not edit core from a feature PR. Open a separate issue labelled `core` first, land it, then build the feature on top.

## Custom ports

`npm run dev` starts api (`PORT`, default 3001), worker and web (`WEB_PORT`, default 3000). Override per run, e.g. `PORT=4901 WEB_PORT=4902 API_ORIGIN=http://localhost:4901 CORS_ORIGIN=http://localhost:4902 npm run dev`. `WEB_PORT` is read from the shell environment (not `.env`); `npm run start -w @dt/web` honours it too.

## Shared Redis, several worktrees

Each worktree uses its own `DB_NAME`; BullMQ keys and the realtime channel are namespaced by `QUEUE_PREFIX` (default `dtsolar-<DB_NAME>`), so workers never pick up another worktree's jobs. Jest sets a unique prefix per test file and removes only its own keys.
Before this change all queues lived under the default `bull:` prefix. Those keys (and the old repeatable schedulers) are now orphaned and harmless; on a dev machine nobody else is using, remove them with
`redis-cli --scan --pattern 'bull:*' | xargs -r redis-cli del` (documented only: check that no other process still runs an older build first).
`npm run dev:worker` runs its own Nest watcher (`tsconfig.worker.json`, output `apps/api/dist-worker`, entry `worker`), separate from the API's `dist`. It compiles, starts the worker, and restarts it after every successful rebuild, so it can be started, stopped or restarted alone at any time and never reads a half-written `dist` (the old launcher watched the API's `dist` and died with `Cannot find module .../dist/worker.js`).

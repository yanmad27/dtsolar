# e2e proof scripts (issue #12)

Playwright scripts that produced `docs/design/proof/e2e/`. Evidence tooling only, not part of the app build.

- The committed, maintained smoke spec is `apps/web/e2e/smoke.spec.ts` (`npm run e2e`, see `docs/CONTRIBUTING.md`); these scripts stay as ad hoc evidence tooling.
- Not wired into `npm test`; run by hand against a stack on API 4601 / web 4602 (`lib.mjs` has the URLs and the `/tmp/e2ef` state dir; adjust to taste).
- Install in an empty directory: `npm i playwright@1.65.2 && npx playwright install chromium`, copy `scripts/e2e/*.mjs` there.
- Passwords are replaced by placeholders; substitute them in the temp copies only: `E2E_PASSWORD_PLACEHOLDER` (new orgs, at least 8 characters) and `E2E_DTSOLAR_PASSWORD_PLACEHOLDER` (the seed demo password, in CLAUDE.md).
- Screenshots go to `$E2E_OUT` (default `/tmp/e2ef/out`); copy them into `docs/design/proof/e2e/` afterwards. Entity ids are shared through `/tmp/e2ef/ids.json`: run `ids.mjs` after `j3`, `j5`, `k1` and `j7`.
- Order of the new-org journey: `j1 j2 j3 (ids) j4 j5 (ids) j6 k1 (ids) x11 j7 (ids) j8 j9 k2 j10`; then `iso` (isolation), `dts` (7-step rehearsal, timed), `audit` (copy audit), `rearm`/`rearm2` (re-arm probe), `m1` (/monitoring search), `s5` (step 5 re-capture at 1440x1500 so the whole plan is visible).
- `run.sh <label> <cmd...>` logs command, exit code and duration to `/tmp/e2ef/commands.txt`.

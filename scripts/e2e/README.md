# e2e proof scripts (issue #12)

Playwright scripts that produced `docs/design/proof/e2e/`. Evidence tooling only, not part of the app build.

- The committed, maintained smoke spec is `apps/web/e2e/smoke.spec.ts` (`npm run e2e`, see `docs/CONTRIBUTING.md`); these scripts stay as ad hoc evidence tooling.
- Not wired into `npm test`; run by hand against a stack on API 4601 / web 4602 (`lib.mjs` has the URLs and the `/tmp/e2ef` state dir; adjust to taste).
- Install in an empty directory: `npm i playwright@1.65.2 && npx playwright install chromium`, copy `scripts/e2e/*.mjs` there.
- Passwords are replaced by `E2E_PASSWORD_PLACEHOLDER`; substitute your own (DTSOLAR demo password is in CLAUDE.md) before running.
- Order of the new-org journey: `j1 j2 j3 j4 j5 j6 k1 x11 j7 j8 j9 k2 j10`; then `iso` (isolation), `dts` (7-step rehearsal, timed), `audit` (copy audit), `rearm`/`rearm2` (re-arm probe), `m1` (/monitoring search), `s5` (step 5 re-capture at 1440x1500 so the whole plan is visible).
- `run.sh <label> <cmd...>` logs command, exit code and duration to `/tmp/e2ef/commands.txt`.

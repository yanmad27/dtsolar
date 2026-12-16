# tools/

- `eslint-core-boundary.js` — lint rule keeping core paths from importing feature code; `lint-fixtures/check-boundaries.mjs` proves it (run by `npm run lint`).
- `check-migration-timestamps.mjs` — fails on duplicate migration timestamps and, given `--base-ref <ref>`, on new migrations not newer than the base branch's latest (#105). CI `verify` runs it; locally `npm run check:migrations -- --base-ref origin/main`. Fixture tests: `npm run test:tools`.

# Contributing (issue → branch → PR → CI → squash-merge)

- Branch: `issue-<n>-<slug>` from latest `main`; one issue per branch/PR. Never push to `main`.
- Commits: English, conventional (`feat(api): …`, `fix(web): …`, `docs: …`, `chore: …`).
- PR: use the template, start with `Closes #<n>`, fill Verification with commands + results; screenshots for UI.
- Merge: CI green + review, then `gh pr merge <pr> --squash --delete-branch`.
- Core (`apps/api/src/core`, `apps/api/src/common`, `apps/api/src/database/migrations/helpers`, `apps/web/src/core`, `packages/shared/src/core`): changed only by issues/PRs labelled `core`; features never touch it.

## Run CI checks locally
```
cp .env.example .env && npm run db:up
npm ci && npm run lint && npm run typecheck && npm run db:migrate && npm test && npm run build
```
Do not set `NODE_ENV` for `npm run build` (Next.js breaks on non-standard values). CI mirrors this against mysql:8 + redis:7 service containers.

## Core vs features: how it is enforced
- **Lint (`npm run lint`)**: deny-by-default. A file in a core path may import only other core paths, Node built-ins and npm packages, `@dt/shared` (public entry only) and a short file-level infrastructure allowlist (`ALLOWLIST` in `tools/eslint-core-boundary.js`, each entry commented). Everything else is an error: feature dirs, new directories, cross-workspace relative imports, `@/` or `src/` paths that resolve outside core, and computed dynamic `import()`/`require()` (use string literals). Features may import core freely. `tools/lint-fixtures/check-boundaries.mjs` (run by `npm run lint`) proves violations are flagged, legal imports pass, and parse errors never count as clean. Extending the allowlist is a core change: open a `core` issue first.
- **CI `core-guard`**: a PR touching a core path fails unless it carries the `core` label.
- **CODEOWNERS**: core paths request the owner's review (blocking it needs branch protection, a repo setting).
- **Core lacks something?** Do not edit core from a feature PR. Open a separate issue labelled `core` first, land it, then build the feature on top.

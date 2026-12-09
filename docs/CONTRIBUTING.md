# Contributing (issue → branch → PR → CI → squash-merge)

- Branch: `issue-<n>-<slug>` from latest `main`; one issue per branch/PR. Never push to `main`.
- Commits: English, conventional (`feat(api): …`, `fix(web): …`, `docs: …`, `chore: …`).
- PR: use the template, start with `Closes #<n>`, fill Verification with commands + results; screenshots for UI.
- Merge: CI green + review, then `gh pr merge <pr> --squash --delete-branch`.
- Core (`apps/api/src/core`, `apps/api/src/common`, `apps/api/src/database/migrations/helpers`, `apps/web/src/core`, `packages/shared`): changed only by issues/PRs labelled `core`; features never touch it.

## Run CI checks locally
```
cp .env.example .env && npm run db:up
npm ci && npm run lint && npm run typecheck && npm run db:migrate && npm test && npm run build
```
Do not set `NODE_ENV` for `npm run build` (Next.js breaks on non-standard values). CI mirrors this against mysql:8 + redis:7 service containers.

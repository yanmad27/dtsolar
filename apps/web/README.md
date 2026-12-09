# @helio/web — Next.js (App Router)

Port 3000. `/api/*` is rewritten to `API_ORIGIN` (default `http://localhost:3001`) so the httpOnly
`dt_refresh` cookie is same-origin. Access token is kept in memory only (`src/lib/api/client.ts`).

- `npm run dev -w @helio/web` · `build` · `lint` · `typecheck` · `test`
- Types in `src/lib/contract.ts` are TEMP; swap for `@dt/shared` at integration.

## Dev mock API (no Nest/MySQL needed)
`npm run mock-api -w @helio/web` starts `scripts/mock-api.mjs` on :3001 (login/refresh/logout/me/dashboard/analysis
per contract-v1, demo seed data). Login: `DTSOLAR` / `admin@dtsolar.vn` / `demo123`.
`ACCESS_TTL_S=5 npm run mock-api -w @helio/web` makes access tokens expire in 5s to exercise refresh-on-401
(each rotation logs `refresh #n`). Not bundled into the app.

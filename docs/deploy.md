# Deploy (Dokploy, Docker Compose)

Production stack: `docker-compose.dokploy.yml` + `Dockerfile` (targets `api`, `web`). Services: `mysql:8`, `redis:7`, `migrate` (one-shot), `api`, `worker`, `web`.
Named volumes: `mysql_data`, `redis_data`, `storage_data` (uploaded files, mounted at `/data/storage` in api and worker).

## Routing
One Dokploy domain (Traefik, HTTPS) → service `web`, port `3000`, path `/`. No path rules needed: `web` proxies `/api/*` and `/socket.io/*`
(including the websocket upgrade) to `api:3001` through the rewrites in `apps/web/next.config.mjs` (`API_ORIGIN` is baked at build, default `http://api:3001`).
Only `web` is exposed; api, mysql and redis stay on the private compose network.

## Migrations and seed
The `migrate` service runs on every deploy: `migration:run` then the demo seed. Both are idempotent (re-run verified: "No migrations are pending", seed OK), so no
"seed once" bookkeeping is needed. `migrate` mounts `storage_data` because the attachment seed writes file bytes under `STORAGE_ROOT`.

**`SEED_DEMO`** (default `true`; `false` runs migrations only). Redeploying with `SEED_DEMO=true` **restores the seed-owned demo fields**: role names and permissions of the demo orgs, demo users' full name and role, and the seeded demo sites' fields (and re-creates any missing seeded rows/attachment files). User-created records and all passwords (existing hashes are never touched) are kept. Set `SEED_DEMO=false` after the first deploy if the demo data will be edited by hand. `api` and `worker` start only after `migrate` completes successfully.

## Environment (set in the Dokploy app, never in the repo)
Required: `DB_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `REDIS_PASSWORD`, `JWT_SECRET` (random, ≥32 chars), `CORS_ORIGIN` (the public origin, e.g. `https://<host>`).
Optional: `DB_NAME` (default `dtsolar`), `DB_USER` (default `dtsolar`), `QUEUE_PREFIX` (default `dtsolar-<DB_NAME>`), `COOKIE_SECURE` (default `true`; set `false` only for plain-http testing), `TRUST_PROXY` (default `2`, see below).
Compose fixes `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` (mysql2 needs it for MySQL 8 auth over the private network's plain TCP).

### Existing production deployment: pinned names
Production keeps its original physical DB name, DB user, queue prefix and compose `appName`/volumes. They are pinned through the Dokploy env keys `DB_NAME`, `DB_USER` and `QUEUE_PREFIX`, so the repo defaults above do not repoint it. **Never change the compose `appName`** (it names the volumes). The pinned values live only in the Dokploy env, not in this repo.

### Legacy host redirect
`REDIRECT_FROM_HOSTS` (comma-separated legacy hostnames, exact match, port ignored) and `CANONICAL_ORIGIN` (e.g. `https://dtsolar.rsrm.dev`). When both are set, the `web` Next.js middleware (`apps/web/src/middleware.ts`) answers **page** requests whose `x-forwarded-host` (else `Host`) is a legacy host with a redirect to `CANONICAL_ORIGIN` + path + query, trailing slash kept: `301` for GET/HEAD, `308` for other methods. It does nothing when the canonical host equals the request host or is itself listed (loop guard). `/api` and `/socket.io` are deliberately excluded from the middleware: a matched route makes Next buffer request bodies (10MB cap), which would truncate large uploads through the `/api` rewrite. So the old host redirects pages while its API and websocket stay usable (proxied as before) until the old host is retired. Read at runtime (`next start`), so changing the values needs a restart, not a rebuild. Users on the old host must log in again on the new one (the refresh cookie is host-only).

### Env variables added later and Dokploy API updates
`ANTHROPIC_API_KEY` and `GITHUB_ISSUES_TOKEN` will be added to the env later. The owner may add variables in the Dokploy UI at any time, so any update of the env through the Dokploy API must read the current env, change only the intended keys and write the whole thing back (read-modify-write); never send a freshly built env.

## Demo reset

The public demo is consumable (for example, completing a ticket linked to a seeded alert resolves that alert for good). The operator can restore the demo orgs (`organizations.is_demo = 1`: DTSOLAR, DEMO2) to their seeded state without recreating the stack. The migrate step runs `migrations → demo reset → seed`.

**Before you reset**: take a backup (see `docs/backup.md`). A reset **logs out demo users** (their sessions are deleted) and **changes demo IDs** (rows are deleted and re-created), so open demo links and tokens stop working.

**Reset**
1. In the Dokploy env set `DEMO_RESET_TOKEN` to a **new** random value: `openssl rand -hex 16`.
2. Deploy.
3. Open the `migrate` log and check its exit status. Success logs `Demo reset done: orgs DTSOLAR, DEMO2 (rows deleted N, files removed M), re-seeded`. If `migrate` fails, on a redeploy the **old `api` and `worker` normally keep running** on the previous release (they are not stopped); read the migrate log for the reason, fix it and redeploy.
4. **Clear `DEMO_RESET_TOKEN`** from the Dokploy env (applies on the next deploy).

**If it stops half-way.** The deletes and the token record commit together (`demo_resets.status = committed`, with the list of files to remove). If the process dies or the re-seed fails afterwards, migrate fails with `reset committed; redeploy to finish (resumes automatically)`. **Do not change the token until the SQL check below shows `done`.** Redeploy with the **same** token: it logs `… but not finished, resuming file cleanup and seed`, finishes the file cleanup and the seed without deleting rows again, and marks the row `done`. A resume finishes the seed even if `SEED_DEMO=false` is set. Removing a file is best-effort (logged as `could not remove file …` and skipped); it never fails the deploy.

**Why a forgotten value is harmless.** Each token is stored as a sha256 in `demo_resets`. Once `done`, a deploy with the same value logs `DEMO_RESET_TOKEN already consumed at <time>, skipped` and changes nothing, so auto-deploy on later pushes to `main` never repeats a reset. The next reset needs a different value. An empty or unset value logs `DEMO_RESET_TOKEN not set, demo reset skipped`.

**Verify it is off.**
- The Dokploy env has no `DEMO_RESET_TOKEN`, or the latest `migrate` log shows exactly `DEMO_RESET_TOKEN not set, demo reset skipped` or `DEMO_RESET_TOKEN already consumed at …, skipped` (never `Demo reset done` or `resuming`).
- `SELECT consumed_at, status, orgs FROM demo_resets ORDER BY id DESC LIMIT 3;` shows only `done` rows.

**Schema note.** The `demo_resets` migration was edited in place before merge: a local DB that applied an earlier draft needs `docker compose down -v` (or dropping `demo_resets` and its `migrations` row).

**Restoring an older DB backup.** A backup taken before a reset does not contain its ledger row, so a `DEMO_RESET_TOKEN` still set in the env would reset again on the next deploy. **Clear `DEMO_RESET_TOKEN` before restoring.**

**Scope (what it touches).** Only rows whose `organization_id` belongs to an `is_demo = 1` org, across every table that has an `organization_id` column (discovered from the live schema, so new tables are included), deleted in foreign-key order in one transaction; then those orgs' own files under `STORAGE_ROOT` (only paths of their `files` rows, never through symlinks or `..`); then the normal seed. Only one reset runs at a time (a MySQL named lock `dtsolar_demo_reset` around the whole run; a second run waits, then skips or resumes). It locks only the demo `organizations` rows and the demo-owned rows of tables other tables reference, so other tenants can keep signing up during a reset. It refuses before deleting anything (migrate fails, token not consumed) when no `is_demo = 1` org exists, when a non-demo row references a demo row through a foreign key, when a table without `organization_id` cascades or nulls from a tenant table, or when `SEED_DEMO=false` is set for a new reset. Non-demo tenants (real company signups), their files, global tables and the `organizations` rows are never touched; nothing is dropped or truncated. Local run: `DEMO_RESET_TOKEN=$(openssl rand -hex 16) npm run demo:reset -w @dt/api`.

## TRUST_PROXY and Cloudflare
The real path is Cloudflare → Traefik → web (Next rewrite proxy) → api, i.e. up to 3 trusted hops, so `TRUST_PROXY=3` would give the real client IP **only if Cloudflare is the only way in** (otherwise a client can spoof `X-Forwarded-For`). The value stays env-driven; the compose default `2` is conservative. Phase 2 sets the final value after reading the actual `X-Forwarded-For` chain on the live site and checking whether the origin is reachable bypassing Cloudflare; if not provable it keeps `2` and records that. The effect is only the per-IP auth throttle key.

## Redeploys
Auto-deploy from the `main` branch (Dokploy webhook/GitHub). Images are rebuilt from the repo; data lives in the named volumes and survives redeploys.

## Local smoke test
```
docker compose -p dtsolar-deploytest -f docker-compose.dokploy.yml -f <override publishing web/api ports> --env-file <test env> up -d --build --wait
docker compose -p dtsolar-deploytest -f docker-compose.dokploy.yml --env-file <test env> down -v
```

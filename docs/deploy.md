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
Optional: `DB_NAME` (default `helio`), `DB_USER` (default `helio`), `COOKIE_SECURE` (default `true`; set `false` only for plain-http testing), `TRUST_PROXY` (default `2`, see below).
Compose fixes `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` (mysql2 needs it for MySQL 8 auth over the private network's plain TCP).

## Demo reset

The public demo is consumable (for example, completing a ticket linked to a seeded alert resolves that alert for good). The operator can restore the demo orgs (`organizations.is_demo = 1`: DTSOLAR, DEMO2) to their seeded state without recreating the stack. The migrate step runs `migrations → demo reset → seed`.

**Reset**
1. In the Dokploy env set `DEMO_RESET_TOKEN` to a **new** random value, for example the output of `date +%s`.
2. Deploy.
3. In the `migrate` log look for `Demo reset done: orgs DTSOLAR, DEMO2 (rows deleted N, files removed M), re-seeded`. A failed reset fails `migrate`, so `api`/`worker` do not start; fix the cause (the log says why) and redeploy.
4. **Clear `DEMO_RESET_TOKEN`** from the Dokploy env afterwards (next deploy).

**Why a forgotten value is harmless.** Each consumed token is stored as a sha256 in the `demo_resets` table (with the time and the orgs reset). A deploy whose value is already recorded logs `DEMO_RESET_TOKEN already consumed at <time>, skipped` and changes nothing, so auto-deploy on later pushes to `main` never repeats a reset. The next reset needs a different value. An empty or unset value logs `DEMO_RESET_TOKEN not set, demo reset skipped`.

**Verify it is off.** The Dokploy env has no `DEMO_RESET_TOKEN`, or the latest `migrate` log shows `not set` or `skipped` (never `Demo reset done`).

**Scope (what it touches).** Only rows whose `organization_id` belongs to an `is_demo = 1` org, across every table that has an `organization_id` column (discovered from the live schema, so new tables are included), deleted in foreign-key order in one transaction together with the token record; then those orgs' own files under `STORAGE_ROOT` (only paths of their `files` rows), then the normal seed. Non-demo tenants (real company signups), their files, global tables and the `organizations` rows are never touched; nothing is dropped or truncated. It refuses (migrate fails, exit 1) when no `is_demo = 1` org exists or when `SEED_DEMO=false` is set (the demo would stay empty). Local run: `DEMO_RESET_TOKEN=$(date +%s) npm run demo:reset -w @dt/api`.

## TRUST_PROXY and Cloudflare
The real path is Cloudflare → Traefik → web (Next rewrite proxy) → api, i.e. up to 3 trusted hops, so `TRUST_PROXY=3` would give the real client IP **only if Cloudflare is the only way in** (otherwise a client can spoof `X-Forwarded-For`). The value stays env-driven; the compose default `2` is conservative. Phase 2 sets the final value after reading the actual `X-Forwarded-For` chain on the live site and checking whether the origin is reachable bypassing Cloudflare; if not provable it keeps `2` and records that. The effect is only the per-IP auth throttle key.

## Redeploys
Auto-deploy from the `main` branch (Dokploy webhook/GitHub). Images are rebuilt from the repo; data lives in the named volumes and survives redeploys.

## Local smoke test
```
docker compose -p helio-deploytest -f docker-compose.dokploy.yml -f <override publishing web/api ports> --env-file <test env> up -d --build --wait
docker compose -p helio-deploytest -f docker-compose.dokploy.yml --env-file <test env> down -v
```

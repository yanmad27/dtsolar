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

## TRUST_PROXY and Cloudflare
The real path is Cloudflare → Traefik → web (Next rewrite proxy) → api, i.e. up to 3 trusted hops, so `TRUST_PROXY=3` would give the real client IP **only if Cloudflare is the only way in** (otherwise a client can spoof `X-Forwarded-For`). The value stays env-driven; the compose default `2` is conservative. Phase 2 sets the final value after reading the actual `X-Forwarded-For` chain on the live site and checking whether the origin is reachable bypassing Cloudflare; if not provable it keeps `2` and records that. The effect is only the per-IP auth throttle key.

## Redeploys
Auto-deploy from the `main` branch (Dokploy webhook/GitHub). Images are rebuilt from the repo; data lives in the named volumes and survives redeploys.

## Local smoke test
```
docker compose -p helio-deploytest -f docker-compose.dokploy.yml -f <override publishing web/api ports> --env-file <test env> up -d --build --wait
docker compose -p helio-deploytest -f docker-compose.dokploy.yml --env-file <test env> down -v
```

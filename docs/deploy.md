# Deploy (Dokploy, Docker Compose)

Production stack: `docker-compose.dokploy.yml` + `Dockerfile` (targets `api`, `web`). Services: `mysql:8`, `redis:7`, `migrate` (one-shot), `api`, `worker`, `web`.
Named volumes: `mysql_data`, `redis_data`, `storage_data` (uploaded files, mounted at `/data/storage` in api and worker).

## Routing
One Dokploy domain (Traefik, HTTPS) → service `web`, port `3000`, path `/`. No path rules needed: `web` proxies `/api/*` and `/socket.io/*`
(including the websocket upgrade) to `api:3001` through the rewrites in `apps/web/next.config.mjs` (`API_ORIGIN` is baked at build, default `http://api:3001`).
Only `web` is exposed; api, mysql and redis stay on the private compose network.

## Migrations and seed
The `migrate` service runs on every deploy: `migration:run` then the demo seed. Both are idempotent (re-run verified: "No migrations are pending", seed OK), so no
"seed once" bookkeeping is needed. `api` and `worker` start only after `migrate` completes successfully.

## Environment (set in the Dokploy app, never in the repo)
Required: `DB_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `REDIS_PASSWORD`, `JWT_SECRET` (random, ≥32 chars), `CORS_ORIGIN` (the public origin, e.g. `https://<host>`).
Optional: `DB_NAME` (default `helio`), `DB_USER` (default `helio`), `COOKIE_SECURE` (default `true`; set `false` only for plain-http testing), `TRUST_PROXY` (default `2`: Traefik → web → api).
Compose fixes `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` (mysql2 needs it for MySQL 8 auth over the private network's plain TCP).

## Redeploys
Auto-deploy from the `main` branch (Dokploy webhook/GitHub). Images are rebuilt from the repo; data lives in the named volumes and survives redeploys.

## Local smoke test
```
docker compose -p helio-deploytest -f docker-compose.dokploy.yml -f <override publishing web/api ports> --env-file <test env> up -d --build --wait
docker compose -p helio-deploytest -f docker-compose.dokploy.yml --env-file <test env> down -v
```

# Backup and restore (DT Energy)

Two things must be backed up **together**: the database (PostgreSQL 17 +
TimescaleDB on the #304 target stack; MySQL 8 in production until the #304
cutover) and the storage directory (`STORAGE_ROOT`, e.g. `/var/lib/dt-energy/storage`).
`files` rows in the database reference paths inside the storage directory,
so a DB dump without matching files (or the reverse) is an inconsistent
backup.

Never put credentials in this file or in the repo. Read DB credentials from
the server env file (`/etc/dt-energy/.env`) or a root-only `~/.my.cnf`.

## 1. MySQL (legacy — production until the #304 cutover and its rollback window close; remove after)

Daily logical dump, consistent without locking InnoDB tables:

```sh
mysqldump \
  --single-transaction \
  --routines \
  --triggers \
  --default-character-set=utf8mb4 \
  --set-gtid-purged=OFF \
  -h "$DB_HOST" -u "$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" \
  | gzip > "/var/backups/dt-energy/db/dt-energy-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
```

- `--single-transaction`: consistent snapshot for InnoDB, no table locks.
- `--routines --triggers`: include stored procedures and triggers.
- Pass the password via `~/.my.cnf` or an env var, never on the command
  line where `ps` can see it (the example above is for shape only).
- Retention: keep 7 daily, 4 weekly, 3 monthly dumps; prune older ones.
- Dump files contain personal data: store them root-only (`chmod 600`),
  off the app host if possible, and encrypt at rest.

## 1b. PostgreSQL 17 + TimescaleDB (#304 target)

Load the variables first (the host shell does not read the compose `.env`): `set -a; . ./.env; set +a`, or export `DB_USER` and `DB_NAME` yourself.

Compose service `postgres` (`timescale/timescaledb:2.32.3-pg17`, volume
`pg_data`). Database and user come from `DB_NAME` and `DB_USER` (defaults
`dtsolar`); the password is read from `DB_PASSWORD` and never written in a
command. Run on the host where the compose stack runs:

```sh
# Logical dump, custom format, inside the running container
docker compose exec -T postgres \
  pg_dump -Fc -U "$DB_USER" -d "$DB_NAME" \
  > "/var/backups/dt-energy/db/dt-energy-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

- `-Fc` is the custom format that `pg_restore` reads.
- The restore must use the **same PostgreSQL major and TimescaleDB version**
  as the dump (both are pinned by the image tag above).
- Dump files contain personal data: same handling as the MySQL dumps (root-only
  `chmod 600`, off-host copy, encrypted at rest).

Restore into an **empty** database (TimescaleDB procedure: pre/post restore
calls wrap `pg_restore`):

```sh
# 1. Stop the app (pm2 stop, or stop the api/worker/web containers).
# 2. Create the empty target database, then enable TimescaleDB. Skip the CREATE DATABASE command if the database already exists (it is not idempotent and fails on an existing database):
docker compose exec -T postgres psql -U "$DB_USER" -d postgres -c "CREATE DATABASE \"$DB_NAME\";"
docker compose exec -T postgres psql -U "$DB_USER" -d "$DB_NAME" \
  -c "CREATE EXTENSION IF NOT EXISTS timescaledb;"
# 3. Stop TimescaleDB background workers before the restore:
docker compose exec -T postgres psql -U "$DB_USER" -d "$DB_NAME" \
  -c "SELECT timescaledb_pre_restore();"
# 4. Restore (the dump is streamed into the container on stdin):
docker compose exec -T postgres pg_restore -U "$DB_USER" -d "$DB_NAME" \
  --no-owner -Fc < dt-energy-<ts>.dump
# 5. Return TimescaleDB to normal operation, then refresh statistics:
docker compose exec -T postgres psql -U "$DB_USER" -d "$DB_NAME" \
  -c "SELECT timescaledb_post_restore();" -c "ANALYZE;"
```

- Start the app only after step 5, then check `GET /api/v1/health` and sign in
  as in §3 step 5.
- If the dump is restored into a database that already holds data, stop:
  the procedure assumes an empty target.

Test restores: restore the latest dump into a scratch database
(`DB_NAME=dtsolar_restore_test`, a separate compose project or port) at least
monthly, and check the same counts and file paths as §4. An untested backup is
not a backup.

### Restore drill log

| Date (UTC) | Stack | Result |
|---|---|---|
| 2026-12-16 (UTC) | LOCAL only (compose project `issue-backlog`, port 5437), not production. PostgreSQL 17.12, TimescaleDB 2.32.3 (`timescale/timescaledb:2.32.3-pg17`) | PASS |

Commands (container `issue-backlog-postgres-1`, user `dtsolar`; `docker exec` stands in for `docker compose exec`):
`pg_dump -Fc -d dtsolar > drill.dump`; `CREATE DATABASE dtsolar_restore_test`; `CREATE EXTENSION IF NOT EXISTS timescaledb` (already present in the new database, notice only); `timescaledb_pre_restore()`; `pg_restore --no-owner -Fc -d dtsolar_restore_test < drill.dump`; `timescaledb_post_restore()` and `ANALYZE`. The dev database was only read; the scratch database was dropped afterwards.

- Duration: dump 1 s, restore + post-restore + ANALYZE about 2 s. Dump file 2.2 MB; restored database 37 MB (source dev DB 104 MB, includes bloat the dump does not carry).
- Counts source = restore: organizations 271, sites 169, telemetry_samples 36279, tickets 96, users 192.
- timescaledb 2.32.3 in both; hypertables `site_weather_samples`, `telemetry_samples`, `vendor_readings` in both, chunk counts 25 / 27 / 1 in both.
- `pg_dump` printed a warning about circular foreign keys on the TimescaleDB catalog table `continuous_agg`; the restore finished with exit 0 and no errors.
- Not covered: storage directory restore, app start against the restored DB, the production host (nothing was run there).
- The MySQL commands in §3/§4 below are stale for the PostgreSQL stack; use §1b.
- Evidence: `/tmp/pg-plan/18-proof/drill.log` (local, not in the repo).

## 2. Storage directory

```sh
rsync -a --delete-after "$STORAGE_ROOT"/ "/var/backups/dt-energy/storage/"
# or, for a point-in-time archive:
tar -C "$(dirname "$STORAGE_ROOT")" -czf \
  "/var/backups/dt-energy/storage-$(date -u +%Y%m%dT%H%M%SZ).tar.gz" \
  "$(basename "$STORAGE_ROOT")"
```

- Use the same schedule as the DB dump, run right after it, so both
  snapshots describe the same moment.
- Uploads are append-mostly; `rsync` incremental copies are enough.
  Keep the same retention as the DB dumps.

## 3. Restore (order matters)

1. Stop the app: `pm2 stop dt-energy-api dt-energy-worker dt-energy-web`.
2. Restore the storage directory from the matching snapshot into
   `STORAGE_ROOT` (permissions owned by the app user).
3. Restore the database into an empty schema:
   ```sh
   gunzip -c dt-energy-<ts>.sql.gz | mysql -h "$DB_HOST" -u "$DB_USER" -p "$DB_NAME"
   ```
4. Start the app: `pm2 start ecosystem.config.cjs --env production`.
5. Check `GET /api/v1/health` returns `db: up`, `redis: up`, then sign in
   and download one known file to confirm DB rows and files match.

Restore into a staging database first if the incident allows; do not
overwrite production blind.

## 4. Test restores

- Run a restore of the latest DB dump and storage snapshot into a scratch
  MySQL instance and a scratch `STORAGE_ROOT` at least monthly.
- Verify: row counts for `organizations`, `users`, `files`; a sample of
  `files` rows resolves to existing paths; the app starts against it.
- Record the date, the snapshot used, and the result. An untested backup
  is not a backup.

## Open items

- Redis holds only queues/cache; it is not part of the backup set unless
  the team decides job history must survive a restore.
- Off-host copy and encryption target: not decided (owner to choose).

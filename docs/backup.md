# Backup and restore (DT Energy)

Two things must be backed up **together**: the MySQL database and the
storage directory (`STORAGE_ROOT`, e.g. `/var/lib/dt-energy/storage`).
`files` rows in the database reference paths inside the storage directory,
so a DB dump without matching files (or the reverse) is an inconsistent
backup.

Never put credentials in this file or in the repo. Read DB credentials from
the server env file (`/etc/dt-energy/.env`) or a root-only `~/.my.cnf`.

## 1. MySQL (8, utf8mb4, UTC)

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

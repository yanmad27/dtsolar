#!/usr/bin/env bash
# Smoke test for the pinned PostgreSQL + TimescaleDB image (#304, plan §3): extensions, ICU collation, accent/case behaviour.
# Usage: scripts/db/verify-pg-image.sh            (psql inside the compose `postgres` service)
#        PSQL_CMD="psql -h 127.0.0.1 -U dtsolar dtsolar" scripts/db/verify-pg-image.sh   (any reachable server)
# Runs inside a transaction that is rolled back; leaves nothing behind.
set -euo pipefail
PSQL_CMD="${PSQL_CMD:-docker compose exec -T postgres psql -U ${DB_USER:-dtsolar} -d ${DB_NAME:-dtsolar}}"
OUT="$($PSQL_CMD -v ON_ERROR_STOP=1 -X -A -t <<'SQL'
BEGIN;
CREATE EXTENSION IF NOT EXISTS timescaledb;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE COLLATION vi_ci_ai (provider = icu, locale = 'und-u-ks-level1', deterministic = false);
SELECT 'ext_timescaledb=' || (SELECT count(*) FROM pg_extension WHERE extname='timescaledb');
SELECT 'ext_unaccent=' || (SELECT count(*) FROM pg_extension WHERE extname='unaccent');
SELECT 'icu_collations=' || (SELECT count(*) > 0 FROM pg_collation WHERE collprovider='i');
SELECT 'ci_ai_eq=' || ('HÀ NỘI' = 'ha noi' COLLATE vi_ci_ai);
SELECT 'ci_ai_case=' || ('DTSOLAR' = 'dtsolar' COLLATE vi_ci_ai);
SELECT 'ci_ai_d_eq=' || ('đ' = 'd' COLLATE vi_ci_ai);
SELECT 'unaccent_danang=' || lower(unaccent('Đà Nẵng'));
SELECT 'unaccent_danang_ok=' || (lower(unaccent('Đà Nẵng')) = 'da nang');
SELECT 'unaccent_d_lower=' || unaccent('đ') || ' upper=' || unaccent('Đ');
SELECT 'nfd_unaccent=' || (unaccent(U&'Ha\0300 N\00F4\0323i') = 'Ha Noi');
ROLLBACK;
SQL
)"
echo "$OUT"
if echo "$OUT" | grep -E '=(false|0)$' >/dev/null; then echo "FAIL: image lacks a required capability" >&2; exit 1; fi
echo "OK"

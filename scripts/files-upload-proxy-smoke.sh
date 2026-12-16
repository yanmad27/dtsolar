#!/usr/bin/env bash
# Regression check for #210: uploads up to FILE_MAX_BYTES (50 MiB) must pass the web (Next rewrite) proxy to the API.
# Usage: scripts/files-upload-proxy-smoke.sh [BASE_URL]   (default http://127.0.0.1:3000; demo seed loaded; web + API running)
# Each successful upload is deleted again (soft delete; the stored blob stays). Expects: 15 MB -> 201 (was 500 "Request body exceeded 10MB" before), 49 MB -> 201, 55 MB -> the API's own 413. Not run in CI.
set -euo pipefail
BASE="${1:-http://127.0.0.1:3000}"
API="$BASE/api/v1"
DIR=$(mktemp -d)
trap 'rm -rf "$DIR"' EXIT
TOKEN=$(curl -sf -X POST "$API/auth/login" -H 'content-type: application/json' \
  -d '{"organizationCode":"DTSOLAR","email":"admin@dtsolar.vn","password":"demo123"}' | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).accessToken')
fail=0
check() { # <megabytes (MiB)> <expected http code>
  local f="$DIR/blob-$1.bin" got
  head -c $(($1 * 1024 * 1024)) /dev/zero > "$f"
  got=$(curl -s -o "$DIR/res.json" -w '%{http_code}' -X POST "$API/files" -H "authorization: Bearer $TOKEN" \
    --form-string module=customers --form-string entityType=customer -F "file=@$f;type=application/octet-stream")
  echo "upload $1 MiB ($(wc -c < "$f" | tr -d ' ') bytes) -> HTTP $got (want $2): $(head -c 120 "$DIR/res.json")"
  [ "$got" = "$2" ] || fail=1
  if [ "$got" = 201 ]; then # uploader may delete its own unlinked file (soft delete); assert the cleanup works
    local id del
    id=$(node -pe 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).id' "$DIR/res.json")
    del=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$API/files/$id" -H "authorization: Bearer $TOKEN")
    echo "  delete file $id -> HTTP $del (want 204)"
    [ "$del" = 204 ] || fail=1
  fi
}
check 15 201
check 49 201
check 55 413
[ "$fail" = 0 ] && echo OK || { echo FAIL; exit 1; }

#!/usr/bin/env bash
# Smoke test for POST /api/v1/support/reports through the web (Next rewrite) proxy.
# Usage: scripts/support-reports-smoke.sh [BASE_URL]   (default http://127.0.0.1:3000; demo seed must be loaded)
# Checks: ~400 kB body accepted (202), detail/status 404 across tenants. No secrets are printed.
set -euo pipefail
BASE="${1:-http://127.0.0.1:3000}"
API="$BASE/api/v1"
login() { curl -sf -X POST "$API/auth/login" -H 'content-type: application/json' -d "{\"organizationCode\":\"$1\",\"email\":\"$2\",\"password\":\"demo123\"}" | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).accessToken'; }
A=$(login DTSOLAR tech@dtsolar.vn)
B=$(login DEMO2 admin@demo2.vn)
BODY=$(node -e '
const ev = Array.from({ length: 400 }, (_, i) => ({ t: i, type: "console", level: "error", msg: "x".repeat(1000) }));
process.stdout.write(JSON.stringify({ description: "smoke " + Date.now() + " nut luu khong hoat dong", route: "/dashboard", includeDiagnostics: true, clientEvents: ev }));')
echo "payload bytes: ${#BODY}"
RES=$(curl -s -o /tmp/support-smoke.json -w '%{http_code}' -X POST "$API/support/reports" -H "authorization: Bearer $A" -H 'content-type: application/json' -H 'x-session-id: smoke-session-0001' --data-binary "$BODY")
[ "$RES" = 202 ] || [ "$RES" = 200 ] || { echo "FAIL: POST returned $RES"; exit 1; }
ID=$(node -pe 'JSON.parse(require("fs").readFileSync("/tmp/support-smoke.json","utf8")).id')
echo "POST $RES id=$ID status=$(node -pe 'JSON.parse(require("fs").readFileSync("/tmp/support-smoke.json","utf8")).status')"
code() { curl -s -o /dev/null -w '%{http_code}' "$API/support/reports/$ID$1" -H "authorization: Bearer $2"; }
[ "$(code /status "$A")" = 200 ] || { echo "FAIL: own status"; exit 1; }
[ "$(code /status "$B")" = 404 ] || { echo "FAIL: cross-tenant status not 404"; exit 1; }
[ "$(code '' "$B")" = 404 ] || { echo "FAIL: cross-tenant detail not 404"; exit 1; }
echo "OK: 400 kB POST through the proxy, cross-tenant 404"

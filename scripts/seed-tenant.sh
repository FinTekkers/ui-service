#!/usr/bin/env bash
# US-447: copies named securities from `production` into a customer
# tenant, create-only (scripts/seed-tenant-securities.ts), through a
# seed-role tenant proxy for that tenant: it forwards only that tenant,
# plus `production` for the read-only Security/Search. The proxy's log
# is checked afterwards and kept for audit.
#
#   set -a; . /etc/fintekkers/ui-seed-tenant.env; set +a
#   bash scripts/seed-tenant.sh --tenant giftgrove --securities TBIL,USD
#
# FT_SEED_API_KEY must be an `internal` key: a `customer` key cannot read
# `production`. Refuses `production`, `test` and no tenant with exit 2,
# before the proxy starts. SEED_TENANT_UPSTREAM overrides the broker
# (default 127.0.0.1:8085); SEED_TENANT_LOG_DIR where the log goes.
set -euo pipefail

TENANT=""
ARGS=("$@")
for ((i = 0; i < ${#ARGS[@]}; i++)); do
  if [ "${ARGS[i]}" = "--tenant" ]; then
    TENANT="${ARGS[i + 1]-}"
  fi
done
NAME="$(printf '%s' "$TENANT" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]')"
case "$NAME" in
  "" | production | test)
    echo "seed-tenant: refused, nothing written: tenant \"$TENANT\" is never seeded here (pass --tenant <customer tenant>)" >&2
    exit 2
    ;;
esac
if ! [[ "$TENANT" =~ ^[a-z0-9][a-z0-9_-]*$ ]]; then
  echo "seed-tenant: refused, nothing written: tenant \"$TENANT\" must match ^[a-z0-9][a-z0-9_-]*\$" >&2
  exit 2
fi
if [ -z "${FT_SEED_API_KEY:-}" ]; then
  echo "seed-tenant: refused, nothing written: set FT_SEED_API_KEY (an internal key)" >&2
  exit 2
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UPSTREAM="${SEED_TENANT_UPSTREAM:-127.0.0.1:8085}"
LOG_DIR="${SEED_TENANT_LOG_DIR:-${TMPDIR:-/tmp}}"
LOG="$LOG_DIR/seed-tenant-$NAME-$(date -u +%Y%m%dT%H%M%SZ)-$$.jsonl"

# shellcheck source=scripts/checks/lib/seed-proxy.sh
. "$ROOT/scripts/checks/lib/seed-proxy.sh"
trap stop_seed_proxy EXIT

if ! start_seed_proxy "$LOG" "$UPSTREAM" --tenant "$TENANT"; then
  echo "seed-tenant: the seed proxy did not start" >&2
  exit 1
fi
export FT_SEED_BROKER_URL="127.0.0.1:$PROXY_PORT"
echo "seed-tenant: tenant $TENANT, through the seed proxy on $FT_SEED_BROKER_URL"
STATUS=0
# --prefix, not cd: a relative --file stays the caller's (INIT_CWD).
npm --prefix "$ROOT" run --silent seed:tenant -- "$@" || STATUS=$?
stop_seed_proxy
if ! node "$ROOT/scripts/checks/tenant-proxy.mjs" --check "$LOG"; then
  [ "$STATUS" -ne 0 ] || STATUS=1
fi
echo "seed-tenant: proxy log $LOG"
exit "$STATUS"

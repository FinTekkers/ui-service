#!/usr/bin/env bash
# US-436: e2e.sh's seed step. Seeds tenant `test` through a seed-role
# tenant proxy (scripts/checks/tenant-proxy.mjs --role seed), the only
# proxy that forwards the live, read-only Security/Search as `production`,
# and stops that proxy before returning, so nothing after the seed can
# reach the allowlist.
#
#   FT_SEED_API_KEY=… bash scripts/checks/e2e-seed.sh <tenant log> <seed command…>
#
# Runs the seed command twice, then once more with --verify appended (it
# must find nothing left to write and exactly one of each seeded
# portfolio). Any failure exits 1, so e2e.sh stops before its server
# starts: a run never falls back to the default tenant. Two e2e runs on the
# box take turns here: the seed holds a box-wide lock (E2E_SEED_LOCK).
set -euo pipefail
if [ "$#" -lt 2 ]; then
  echo "usage: e2e-seed.sh <tenant log> <seed command…>" >&2
  exit 2
fi
TENANT_LOG="$1"
shift
: "${FT_SEED_API_KEY:?e2e-seed.sh: set FT_SEED_API_KEY}"
LOCK="${E2E_SEED_LOCK:-/tmp/fintekkers-ui-e2e-seed.lock}"
UPSTREAM="${E2E_SEED_UPSTREAM:-127.0.0.1:8085}"
PROXY_OUT="$(mktemp -t e2e-seed-proxy.XXXXXX.log)"
PROXY_PID=""
stop_proxy() {
  # By PID only: another check on the box runs its own proxies.
  if [ -n "$PROXY_PID" ]; then
    kill "$PROXY_PID" 2>/dev/null || true
    wait "$PROXY_PID" 2>/dev/null || true
    PROXY_PID=""
  fi
  rm -f "$PROXY_OUT"
}
trap stop_proxy EXIT

node scripts/checks/tenant-proxy.mjs --role seed --log "$TENANT_LOG" \
  --upstream "$UPSTREAM" >"$PROXY_OUT" 2>&1 &
PROXY_PID=$!
PROXY_PORT=""
for _ in $(seq 1 50); do
  PROXY_PORT="$(sed -n 's/^tenant-proxy: listening \([0-9]*\)$/\1/p' "$PROXY_OUT")"
  [ -n "$PROXY_PORT" ] && break
  kill -0 "$PROXY_PID" 2>/dev/null || break
  sleep 0.2
done
if [ -z "$PROXY_PORT" ]; then
  cat "$PROXY_OUT"
  echo "e2e-seed: the seed proxy did not start" >&2
  exit 1
fi

exec 9>"$LOCK"
if ! flock -w 1800 9; then
  echo "e2e-seed: another run held the seed lock $LOCK for 30 min" >&2
  exit 1
fi
export FINTEKKERS_TENANT=test
export FT_SEED_BROKER_URL="127.0.0.1:$PROXY_PORT"
for pass in 1 2 verify; do
  if [ "$pass" = verify ]; then
    set -- "$@" --verify
  fi
  if ! "$@"; then
    echo "e2e-seed: FAIL seed pass $pass of tenant test" >&2
    exit 1
  fi
done
flock -u 9

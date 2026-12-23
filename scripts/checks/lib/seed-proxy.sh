# US-447: starts and stops a seed-role tenant proxy
# (scripts/checks/tenant-proxy.mjs --role seed). Sourced by
# scripts/checks/e2e-seed.sh and scripts/seed-tenant.sh.
#
#   start_seed_proxy <log> <upstream> [tenant-proxy flags…]
#     sets PROXY_PID and PROXY_PORT; returns 1, printing the proxy's
#     output, when it did not start.
#   stop_seed_proxy
#     stops it by PID only: another check on the box runs its own proxies.
SEED_PROXY_MJS="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/tenant-proxy.mjs"
PROXY_OUT=""
PROXY_PID=""
PROXY_PORT=""

start_seed_proxy() {
  local log="$1" upstream="$2"
  shift 2
  PROXY_OUT="$(mktemp -t seed-proxy.XXXXXX.log)"
  node "$SEED_PROXY_MJS" --role seed --log "$log" --upstream "$upstream" \
    "$@" >"$PROXY_OUT" 2>&1 &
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
    return 1
  fi
}

stop_seed_proxy() {
  if [ -n "$PROXY_PID" ]; then
    kill "$PROXY_PID" 2>/dev/null || true
    wait "$PROXY_PID" 2>/dev/null || true
    PROXY_PID=""
  fi
  if [ -n "$PROXY_OUT" ]; then
    rm -f "$PROXY_OUT"
    PROXY_OUT=""
  fi
}

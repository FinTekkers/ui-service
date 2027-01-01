#!/usr/bin/env bash
# Browser e2e: the sidebar-links-after-login journey (US-203), against a
# production build this script starts and the broker already running on the
# host. (vite dev can't load @grpc/grpc-js in SSR here, so build like prod.)
# Fails if the journey is skipped or not run, not only if it fails.
#
# Every run logs each test's result. Screen capture, diff and approval are
# not done here (US-262): Horizon's shared runner captures the screens
# listed in .horizon/screenshots.json into the gitignored .horizon/screenshots/.
# Horizon's run_checks() runs it as the `screenshots` slot, so its capture is
# in that slot's log, not this script's.
#
# It also runs the prices page and the sibling data pages' suites (US-209),
# and the US-209 AAPL journey must pass. e2e-report.mjs judges each run.
#
# US-283: the specs for the area this branch changed run first, and the
# check stops if they fail; the rest run only after they pass.
#
# First (US-224) it logs the ledger-models version under test (install.sh
# refreshes it within package.json's range) and runs build-local.sh, the
# box's `python build.py --local` build, end to end in a fresh clone.
# Since US-281 build-local.sh runs only when build inputs or the ledger-models
# version change against origin/main, and always when the base is unknown.
#
# The e2e user's session (US-233) is FT_E2E_API_KEY, provisioned by BS-31
# and passed in by Horizon (HZ-494), set as the ft_api_key cookie with
# ft_user_email from FT_E2E_EMAIL. No test logs in: a login rotates the key
# and breaks any other run using it. A missing variable fails the check.
set -euo pipefail
missing=0
for var in FT_E2E_EMAIL FT_E2E_API_KEY; do
  if [ -z "${!var:-}" ]; then
    echo "e2e: $var is not set (Horizon provides it, HZ-494; e2e API key missing or expired? re-run BS-31's provisioning)" >&2
    missing=1
  fi
done
[ "$missing" = 0 ] || exit 1
npm ls @fintekkers/ledger-models
# US-281: build-local.sh only when a build input changed against origin/main
# or install.sh resolved a ledger-models version other than main's lock. Any
# read that fails (no origin/main, no lock, no install) runs it, as before.
run_build_local=1
base="$(git merge-base origin/main HEAD 2>/dev/null || true)"
if [ -z "$base" ]; then
  echo "e2e: build-local runs (base branch unknown)"
elif ! changed="$(git diff --name-only "$base" HEAD 2>/dev/null)"; then
  echo "e2e: build-local runs (git diff against origin/main failed)"
elif grep -Eq '^(build\.py|scripts/checks/(build-local\.sh|test_build_py\.py)|package(-lock)?\.json|(vite|svelte)\.config\..*)$' <<<"$changed"; then
  echo "e2e: build-local runs (build inputs changed)"
else
  installed="$(node -p 'JSON.parse(require("fs").readFileSync("node_modules/@fintekkers/ledger-models/package.json", "utf8")).version' 2>/dev/null || true)"
  locked="$(git show origin/main:package-lock.json 2>/dev/null | node -e '
    let s = "";
    process.stdin.on("data", (d) => (s += d)).on("end", () => {
      console.log(JSON.parse(s).packages["node_modules/@fintekkers/ledger-models"].version);
    });
  ' 2>/dev/null || true)"
  if [ -z "$installed" ] || [ -z "$locked" ]; then
    echo "e2e: build-local runs (ledger-models version unknown: installed '${installed}', main's lock '${locked}')"
  elif [ "$installed" != "$locked" ]; then
    echo "e2e: build-local runs (ledger-models $installed differs from main's lock $locked)"
  else
    run_build_local=0
  fi
fi
if [ "$run_build_local" = 1 ]; then
  bash scripts/checks/build-local.sh
else
  echo "e2e: build-local skipped (no build inputs changed)"
fi

# A free port unless E2E_PORT is set: two ui-service checks on the box at
# once (Horizon runs 2 concurrently) both bound 4203, and the second one's
# requests went to the first one's server (US-396, 21 Dec).
PORT="${E2E_PORT:-$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')}"
BASE_URL="http://127.0.0.1:${PORT}"
JOURNEY="sidebar-links-after-login.spec.ts"
SPECS=(
  "tests/e2e/$JOURNEY"
  tests/e2e/securities-filters-ledger-models.spec.ts
)
# US-209: the prices page and the sibling data pages' suites. They use the
# config's storageState, which this script writes (no grpcurl setup project).
# Data-dependent tests may skip. Every spec must be in the report, and no test
# may fail unless it is listed in KNOWN_FAILING below.
# US-225: the securities specs are listed by name, not by a securities-*
# glob, because securities-filters-ledger-models.spec.ts already runs in
# SPECS above and the glob ran it twice. Add any new securities-*.spec.ts
# here by name, or it will not run.
REGRESSION_SPECS=(
  tests/e2e/prices.spec.ts
  # US-460: the chart's dividend, split and coupon markers, legend, toggle
  # and events table at 1280 and 390 px. Its own mock broker and server,
  # never 8085.
  tests/e2e/prices-events.spec.ts
  # US-460 metric 5: 91282CMM0's coupons and AAPL's dividends and splits on
  # the host, read only; skips when the host lacks the price history.
  tests/e2e/prices-events-live.spec.ts
  tests/e2e/securities-default-issuer.spec.ts
  tests/e2e/securities-product-type-leaf.spec.ts
  tests/e2e/securities-search.spec.ts
  # US-417: grid rows open /data/securities/<uuid>, ?uuid= redirects there,
  # Delete doesn't navigate. Its own mock broker and server, never 8085.
  tests/e2e/securities-detail-page.spec.ts
  # US-471: OSI search (both spaces kept, the box fits the symbol at 1280 and
  # fills its cell at 390 px) and the option create form's preview and
  # violations. Its own mock broker and server, never 8085.
  tests/e2e/securities-option-osi.spec.ts
  # US-472: an option's Valuation card (seven tiles 4 + 3, units, dates,
  # projected dividends, absence reasons, UNAVAILABLE leaves the page usable)
  # and the positions "Option measures" columns. Their own mock broker and
  # server, never 8085.
  tests/e2e/securities-option-valuation.spec.ts
  tests/e2e/positions-option-measures.spec.ts
  # US-523: Fetch position sends the recorded request with every toggle on.
  tests/e2e/positions-identifier-filter.spec.ts
  # US-487: an ETF, a bond and an option security page have no sideways
  # scroll at 375 px, and box widths at 1280 px match origin/main. Its own
  # mock broker and server, never 8085.
  tests/e2e/securities-phone-width.spec.ts
  # US-488: picking 24 Dec 2026 on /data/curves, /data/treasury_curve, the
  # TIPS Pricer and an option's page (?asOf=) shows 24 Dec and sends the end
  # of 24 Dec in New York, with the browser in UTC and America/Los_Angeles.
  # Its own mock brokers and servers, never 8085.
  tests/e2e/as-of-picked-date.spec.ts
  # US-474: /data/options/expired lists the positions marked "expired,
  # awaiting exercise"; only Book sends, once per click; a refusal stays on
  # its row; a booked row drops out. Its own mock broker and server, never
  # 8085.
  tests/e2e/options-expired.spec.ts
  # US-419: a Treasury note's page shows its cashflow schedule from the host
  # broker (valuation at its latest stored price); skips with no stored price.
  tests/e2e/securities-cashflows.spec.ts
  tests/e2e/transactions-*.spec.ts
  tests/e2e/portfolio*.spec.ts
  tests/e2e/curves-*.spec.ts
  # US-525: the four pro market-data pages' header/choices/chart/table
  # order, units and keys, 100-row paging, and no sideways scroll at
  # 1440 and 375 px. Its own mock brokers and servers, never 8085.
  tests/e2e/pro-data-pages-layout.spec.ts
  # US-212: the pages whose decimals now go through fromDecimalProto /
  # toDecimalProto: the calculators send a bytes + scale price to valuation,
  # and the CPI page reads its prices back.
  tests/e2e/calculators-numerical.spec.ts
  tests/e2e/tips-calculator-reference-cpi.spec.ts
  tests/e2e/cpi-index-page-data.spec.ts
  # US-229: Current CPI from the price service's CPI-U readings.
  tests/e2e/tips-calculator-current-cpi.spec.ts
  # US-237: the CUSIP dropdowns list securities; a TIPS pick fills Reference CPI.
  tests/e2e/calculators-cusip-dropdowns.spec.ts
  # US-243: the redesigned homepage: sections, layout and same-site links
  # logged out. US-250: the AAPL chart logged out, with FT_HOMEPAGE_API_KEY.
  tests/e2e/home-sections.spec.ts
  tests/e2e/home-links.spec.ts
  # US-251: the Free data explorer's hide rule leaves other routes' Navbar.
  tests/e2e/free-shell-scope.spec.ts
  # US-252: /free/soma logged out: its 7 sections, the MBS toggle and the
  # code cards.
  tests/e2e/free-pages.spec.ts
  # US-444: /free/soma-pnl logged out, desktop and 390 px: the top
  # sentence, period picker, four parts, notes, source links, and the links
  # to and from /free/soma and /free's dataset list.
  tests/e2e/free-soma-pnl.spec.ts
  # US-505: /free/soma-coupon on recorded data (mock SOMA broker plus
  # a local rates stub): the page, tabs, picker and list entry, no
  # sideways scroll, no label or headline overlap, and the low-point
  # label clear of the lines, at 1280 px and 375 px.
  # The file keeps US-500's name because the checks also run main's list on a branch.
  tests/e2e/free-soma-notes.spec.ts
  # US-300: a page served on localhost loads no GA tag and calls no
  # googletagmanager.com.
  tests/e2e/no-analytics-on-localhost.spec.ts
  # US-356: /contactus in the public-site shell: the journey from /, field
  # errors, and computed form styles matching /free/request.
  tests/e2e/contactus.spec.ts
  # US-386: /benchmark logged out: reached from /free's nav, 200, no form,
  # the live leaderboard or "Results unavailable".
  tests/e2e/benchmark.spec.ts
  # US-389: /benchmark → /benchmark/methodology → back, full-width text at
  # 1280 px, and no sideways scroll at 375 px with tables scrolling in cards.
  tests/e2e/benchmark-methodology.spec.ts
  # US-521: the signed-in look matches /free — background, Plex, 4.5:1
  # contrast, range buttons, no sideways page scroll at 1440 px, the
  # in-card overflow case over a mock broker, and the /free, / and shell
  # fingerprints. Its own mock broker and server for the overflow case,
  # never 8085.
  tests/e2e/pro-look.spec.ts
  # US-521: the relaxed single-page scrollbar — only the page scrolls
  # up and down; sideways in-card scroll is allowed now.
  tests/e2e/single-page-scrollbar.spec.ts
  # US-522: the Pro frame — the Free-style top bar, the grouped side menu,
  # the phone menu and the Free footer on every signed-in page.
  tests/e2e/pro-frame.spec.ts
  # US-522: the top-bar profile link — keyboard reachable with visible
  # focus, and readable against the header.
  tests/e2e/sidebar-profile.spec.ts
  # US-531: sign-in analytics — login_start/login/sign_up/login_failed by
  # method, the Google failure sentences and retry, no personal data.
  tests/e2e/sign-in-analytics.spec.ts
)
# Tests that fail on the host for lack of data, logged as "known" without
# failing the check. Any other failure fails it, and so does a listed test
# that passes. US-225 emptied the list: a test whose data the host may lack
# now asks the ledger first and skips with the reason (the transactions
# specs), the ≥10k-securities floor was deleted (the host has ~3.5k), and
# the cpi_index test passes since the 14 Oct reload loaded CPI data. Prefer
# such a data-precondition skip to a new entry here.
KNOWN_FAILING=()
PHASE1_REPORT="$(mktemp -t e2e-phase1-report.XXXXXX.json)"
PHASE2_REPORT="$(mktemp -t e2e-phase2-report.XXXXXX.json)"
# US-436: each phase's skipped test ids (e2e-report.mjs), diffed against
# main's list below.
E2E_SKIPPED_FILE="$(mktemp -t e2e-skipped.XXXXXX.txt)"
export E2E_SKIPPED_FILE
LOG="$(mktemp -t e2e-server.XXXXXX.log)"
# The chromium project's storageState (playwright.config.ts): a temp file
# under the gitignored /playwright/.auth/, deleted on exit.
AUTH_STATE=playwright/.auth/user.json
rm -f "$AUTH_STATE"

# Host backends (see the fintekkers-ui unit); overridable for local runs.
# US-436: BROKER_HOST is not among them. It is set to the tenant proxy below,
# whatever the caller's environment holds.
export BROKER_PROTO_PATH="${BROKER_PROTO_PATH:-/opt/fintekkers/broker-service/proto/auth.proto}"
export API_URL="${API_URL:-localhost}"
# $env/static/private imports must exist for the server to load; the spec
# doesn't use Google sign-in or the contact form.
export GOOGLE_CLIENT_ID="${GOOGLE_CLIENT_ID:-e2e}"
export GOOGLE_CLIENT_SECRET="${GOOGLE_CLIENT_SECRET:-e2e}"
export CONTACT_GMAIL_USER="${CONTACT_GMAIL_USER:-}"
export CONTACT_GMAIL_APP_PASSWORD="${CONTACT_GMAIL_APP_PASSWORD:-}"
# US-250: the homepage chart's server-held key. The run reuses the e2e user's
# key; home-sections.spec.ts reads it too, for its price-service probe.
export FT_HOMEPAGE_API_KEY="${FT_HOMEPAGE_API_KEY:-$FT_E2E_API_KEY}"
# US-505: /free/soma-coupon's public rate series point at a closed local
# port, so no check reaches the outside sites; the card names the missing
# sources.
FREE_RATES_PORT="$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
export FREE_RATES_NYFED_URL="http://127.0.0.1:${FREE_RATES_PORT}/nyfed"
export FREE_RATES_FISCAL_URL="http://127.0.0.1:${FREE_RATES_PORT}/fiscal"

npx svelte-kit sync
npx playwright install chromium >/dev/null
# install.sh skips install scripts, so build better-sqlite3's native binding.
npm rebuild better-sqlite3 >/dev/null

npm run build >/dev/null

# US-436: the run reads and writes tenant `test` (ledger_test, BS-49), never
# the live ledger. Every broker call goes through tenant-proxy.mjs, which
# logs each call's tenant to TENANT_LOG and refuses any other tenant, so a
# lost tenant fails the run instead of falling back to production:
# - the seed (e2e-seed.sh) through a `seed` proxy, the only one that lets
#   through the live, read-only Security/Search as `production`; it is
#   stopped before the server starts;
# - the server, Playwright workers and probes through a `main` proxy, which
#   stamps `test` on a call with no tenant (the ledger-models wrapper
#   clients send none) and refuses any other tenant.
# All of these are set unconditionally: an inherited value must not bypass
# the proxy.
export FINTEKKERS_TENANT=test
TENANT_LOG="$(mktemp -t e2e-tenant.XXXXXX.jsonl)"
PROXY_OUT="$(mktemp -t e2e-proxy.XXXXXX.log)"
SERVER_PID=""
PROXY_PID=""
cleanup() {
  # By PID only: another check on the box runs its own server and proxy.
  for pid in "$SERVER_PID" "$PROXY_PID"; do
    [ -n "$pid" ] || continue
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  done
  rm -f "$PHASE1_REPORT" "$PHASE2_REPORT" "$E2E_SKIPPED_FILE" "$LOG" "$TENANT_LOG" "$PROXY_OUT"
  # The session written below is gitignored but not prettier-clean, and it
  # holds the API key; never leave it behind.
  rm -f "$AUTH_STATE"
}
trap cleanup EXIT
# Marks the start of a step in TENANT_LOG; --check requires calls in each.
tenant_step() {
  printf '{"marker":"%s"}\n' "$1" >>"$TENANT_LOG"
}

# Seed tenant `test` before anything reads it: the live securities (same
# UUIDs), ValuationTest and the SOMA portfolio (scripts/seed-e2e-tenant.ts).
# A failed seed stops the check here, before the server starts.
tenant_step seed
if ! FT_SEED_API_KEY="$FT_E2E_API_KEY" bash scripts/checks/e2e-seed.sh \
  "$TENANT_LOG" npm run --silent seed:e2e --; then
  echo "e2e: FAIL seeding tenant test; no spec ran" >&2
  exit 1
fi

node scripts/checks/tenant-proxy.mjs --role main --log "$TENANT_LOG" \
  --upstream 127.0.0.1:8085 >"$PROXY_OUT" 2>&1 &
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
  echo "e2e: tenant proxy did not start" >&2
  exit 1
fi
export BROKER_HOST="127.0.0.1:$PROXY_PORT"
export FT_BROKER_URL="127.0.0.1:$PROXY_PORT"
echo "e2e: tenant $FINTEKKERS_TENANT, broker calls through the tenant proxy on $BROKER_HOST"

tenant_step server
# ORIGIN: adapter-node rejects form POSTs (the login) as cross-site without it.
PORT="$PORT" HOST=127.0.0.1 ORIGIN="$BASE_URL" node build/index.js >"$LOG" 2>&1 &
SERVER_PID=$!

for _ in $(seq 1 60); do
  curl -sf -o /dev/null "$BASE_URL/login" && break
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    cat "$LOG"
    echo "server exited before it was ready" >&2
    exit 1
  fi
  sleep 2
done
curl -sf -o /dev/null "$BASE_URL/login" || {
  cat "$LOG"
  echo "server not ready at $BASE_URL" >&2
  exit 1
}

# The session file must never reach the published screenshots, which the
# shared runner writes to .horizon/screenshots/ (.horizon/screenshots.json).
# No stale-clear here: the runner deletes old PNGs and the old manifest there
# before each capture, and clearing it from this script could delete a fresh
# capture before Horizon publishes it.
if [ -n "$(find .horizon/screenshots \( -name user.json -o -path '*/.auth*' \) 2>/dev/null)" ]; then
  echo "e2e: FAIL session file (.auth/ or user.json) under .horizon/screenshots" >&2
  exit 1
fi

# Save the e2e user's session (no login) where the chromium project's
# storageState expects it. The key comes from the environment, never argv.
# It is written before any spec runs: the SPECS reset storageState to empty,
# so they still build their own session.
node --input-type=module -e '
  import { request } from "@playwright/test";
  import {
    STORAGE_STATE_PATH,
    e2eSessionRejection,
    e2eStorageState,
    getE2ECredentials,
  } from "./tests/e2e/fixtures/auth.ts";
  import { mkdirSync, writeFileSync } from "fs";
  import { dirname } from "path";
  const state = e2eStorageState(process.argv[1], getE2ECredentials());
  const rejection = await e2eSessionRejection({ request }, process.argv[1], state);
  if (rejection) {
    console.error(`e2e: ${rejection}`);
    process.exit(1);
  }
  mkdirSync(dirname(STORAGE_STATE_PATH), { recursive: true });
  writeFileSync(STORAGE_STATE_PATH, JSON.stringify(state), { mode: 0o600 });
' "$BASE_URL"

tenant_step e2e

# US-283: the changed area's specs run first (phase 1), and a failure there
# stops the check; the rest run after (phase 2). select-tests.mjs picks them
# from the diff against origin/main and logs why. With no diff, shared code
# changed or no spec matched, every spec runs in one phase.
UNIVERSE=("${SPECS[@]}" "${REGRESSION_SPECS[@]}")
FIRST=()
REST=()
# Captured first, not read through <(...): a selector crash must not pass
# silently under set -e.
if selection="$(node scripts/checks/select-tests.mjs e2e "${UNIVERSE[@]}")"; then
  while IFS=$'\t' read -r kind value; do
    case "$kind" in
      reason) echo "$value" ;;
      first) FIRST+=("$value") ;;
      rest) REST+=("$value") ;;
    esac
  done <<<"$selection"
else
  echo "e2e: all specs, one phase: select-tests.mjs failed"
  selection=""
fi
# Phase 1 plus phase 2 must be exactly the check's specs, each once. Never
# call Playwright with no files: it would run every spec in tests/e2e/.
ALL="$(printf '%s\n' "${UNIVERSE[@]}" | sort -u)"
if [ "${#FIRST[@]}" = 0 ] ||
  [ "$(printf '%s\n' "${FIRST[@]}" "${REST[@]}" | sort)" != "$ALL" ]; then
  [ -z "${selection:-}" ] ||
    echo "e2e: all specs, one phase: the selection doesn't match the check's specs"
  mapfile -t FIRST <<<"$ALL"
  REST=()
fi

# Runs one phase's specs and judges its report (e2e-report.mjs); Playwright's
# own exit code isn't used, so KNOWN_FAILING can apply.
# --no-deps: the session is written above, so the setup project isn't needed.
run_phase() {
  local label="$1" report="$2"
  shift 2
  PLAYWRIGHT_BASE_URL="$BASE_URL" PLAYWRIGHT_JSON_OUTPUT_FILE="$report" \
    npx playwright test "$@" --project=chromium --no-deps \
    --reporter=list,json || true
  KNOWN_FAILING="$(printf '%s\n' "${KNOWN_FAILING[@]}")" \
    node scripts/checks/e2e-report.mjs "$report" --phase "$label" \
    --expect "$@" --strict "${SPECS[@]}"
}

if [ "${#REST[@]}" = 0 ]; then
  if ! run_phase "one phase" "$PHASE1_REPORT" "${FIRST[@]}"; then
    echo "e2e: one phase failed"
    exit 1
  fi
else
  if ! run_phase "phase 1" "$PHASE1_REPORT" "${FIRST[@]}"; then
    echo "e2e: phase 1 failed: ${#REST[@]} specs not run"
    exit 1
  fi
  if ! run_phase "phase 2" "$PHASE2_REPORT" "${REST[@]}"; then
    echo "e2e: phase 2 failed"
    exit 1
  fi
fi

# US-488: settlement stays on the picked date with the New York end-of-day
# as-of (one TIPS, one RunCurve), read-only through the tenant proxy. Both
# tests must pass: a skip fails the check.
SETTLE_REPORT="$(mktemp -t e2e-settle.XXXXXX.json)"
npx vitest run --config vitest.integration.config.js \
  src/tests/as-of-settlement-e2e.test.ts --reporter=verbose --reporter=json \
  --outputFile.json="$SETTLE_REPORT" || true
if ! node -e '
  // Vitest 0.34 counts a skipped test in numPassedTests: read each status.
  const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  const statuses = r.testResults.flatMap((f) =>
    f.assertionResults.map((a) => a.status)
  );
  console.log(`e2e: as-of-settlement-e2e.test.ts: ${statuses.join(", ")}`);
  if (statuses.length !== 2 || statuses.some((s) => s !== "passed"))
    process.exit(1);
' "$SETTLE_REPORT"; then
  rm -f "$SETTLE_REPORT"
  echo "e2e: FAIL as-of-settlement-e2e.test.ts did not pass both tests (failed or skipped)" >&2
  exit 1
fi
rm -f "$SETTLE_REPORT"

# US-436: no broker call of the run was refused or sent a tenant its proxy
# role may not (only the seed's Security/Search may be `production`), and
# the seed, the server and the specs each made calls through a proxy, the
# specs' including the ledger-models wrappers' searches.
if ! node scripts/checks/tenant-proxy.mjs --check "$TENANT_LOG" \
  --require seed,server,e2e \
  --require-methods e2e:Portfolio/Search,Security/Search,Position/Search; then
  echo "e2e: FAIL a broker call was refused or not tenant test (see tenant-proxy above)" >&2
  exit 1
fi

# US-436: no test is skipped here that main's run, which the checks run first
# in this workspace, did not skip (metric 3). Prints both lists.
if ! node scripts/checks/e2e-report.mjs --new-skips "$E2E_SKIPPED_FILE"; then
  echo "e2e: FAIL a test skipped here is not skipped on main (see above)" >&2
  exit 1
fi

echo "e2e: took ${SECONDS}s"

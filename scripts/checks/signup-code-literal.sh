#!/usr/bin/env bash
# US-446: the sign-up code lives only in env files under /etc/fintekkers/,
# never in source. ui-service reads it from FINTEKKERS_SIGNUP_CODE.
# Fails when src/, scripts/ or tests/ hold a quoted SIGNUP_CODE literal, or a
# brokerProvisionApiKey( call whose third argument is a quoted non-empty
# literal (the call may span lines). When FINTEKKERS_SIGNUP_CODE is set, it
# also fails when a tracked file holds that value. The value goes to grep on
# stdin, never in argv, and only file names are printed, never the line.
# This script holds no copy of the code.
#
# Usage: signup-code-literal.sh [ROOT]   (ROOT defaults to the repo root)
set -euo pipefail

ROOT="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
SELF="$(basename "${BASH_SOURCE[0]}")"
failed=0

dirs=()
for d in src scripts tests; do
  [ -d "$ROOT/$d" ] && dirs+=("$ROOT/$d")
done

# grep_src GREP_ARGS...: grep over the source dirs, skipping build output.
grep_src() {
  [ "${#dirs[@]}" -eq 0 ] && return 0
  grep -rI "$@" \
    --include='*.ts' --include='*.svelte' --include='*.js' \
    --include='*.cjs' --include='*.mjs' --include='*.sh' \
    --exclude-dir=node_modules --exclude-dir=.svelte-kit --exclude-dir=build \
    --exclude="$SELF" \
    "${dirs[@]}" || true
}

hits="$(grep_src -lE "SIGNUP_CODE[[:space:]]*=[[:space:]]*[\"'\`][^\"'\`]+[\"'\`]")"
if [ -n "$hits" ]; then
  echo "signup-code-literal: SIGNUP_CODE is set to a quoted literal; read FINTEKKERS_SIGNUP_CODE instead:"
  echo "$hits"
  failed=1
fi

# perl -0777 reads each file whole, so a call split over lines still matches.
hits=""
while IFS= read -r file; do
  [ -n "$file" ] || continue
  if perl -0777 -ne 'exit(/brokerProvisionApiKey\(\s*[^,()]*,\s*[^,()]*,\s*["\x27`][^"\x27`]+["\x27`]/ ? 0 : 1)' "$file"; then
    hits+="$file"$'\n'
  fi
done <<<"$(grep_src -l 'brokerProvisionApiKey(')"
if [ -n "$hits" ]; then
  echo "signup-code-literal: brokerProvisionApiKey( is passed a quoted sign-up code; pass FINTEKKERS_SIGNUP_CODE instead:"
  printf '%s' "$hits"
  failed=1
fi

code="${FINTEKKERS_SIGNUP_CODE:-}"
code="${code#"${code%%[![:space:]]*}"}"
code="${code%"${code##*[![:space:]]}"}"
if [ -n "$code" ]; then
  if git -C "$ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    files=()
    while IFS= read -r -d '' f; do
      [ -f "$ROOT/$f" ] && files+=("$ROOT/$f")
    done < <(git -C "$ROOT" ls-files -z)
    hits=""
    if [ "${#files[@]}" -gt 0 ]; then
      hits="$(printf '%s\n' "$code" | grep -lIF -f - -- "${files[@]}" || true)"
    fi
  else
    hits="$(printf '%s\n' "$code" | grep -rlIF -f - \
      --exclude-dir=node_modules --exclude-dir=.svelte-kit \
      --exclude-dir=build --exclude-dir=.git -- "$ROOT" || true)"
  fi
  if [ -n "$hits" ]; then
    echo "signup-code-literal: these files hold the FINTEKKERS_SIGNUP_CODE value:"
    echo "$hits"
    failed=1
  fi
fi

if [ "$failed" -ne 0 ]; then
  exit 1
fi
echo "signup-code-literal: OK"

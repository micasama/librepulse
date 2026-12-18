#!/bin/bash
# lint.sh - the linters, as the CI runs them: ruff (Python), eslint (interface), shellcheck (scripts), php -l.
#   bash tests/lint.sh        a missing tool is reported and skipped (the CI has them all)
# eslint comes from package.json: run "npm ci" once in the folder of the software.
# micasama - GPL-3.0-or-later
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
failed=0
step() {   # $1 = label, $2 = tool that must exist, then the command
  local label=$1 tool=$2; shift 2
  printf '  %-12s ' "$label"
  if ! command -v "$tool" >/dev/null; then echo "skipped ($tool missing)"; return; fi
  if out=$("$@" 2>&1); then echo OK; else echo FAILED; printf '%s\n' "$out" | sed 's/^/      /' | tail -40; failed=1; fi
}
echo "Linters"
step "ruff check" ruff ruff check .
step "ruff format" ruff ruff format --check .
if [ -x node_modules/.bin/eslint ]; then step "eslint" node node_modules/.bin/eslint ui
else echo "  eslint       skipped (run npm ci first)"; fi
step "shellcheck" shellcheck shellcheck install.sh uninstall.sh tests/run_tests.sh tests/lint.sh server/librepulse.in
# shellcheck disable=SC2016  # expanded by the inner bash
step "php -l" php bash -c 'for f in server/*.php librenms-plugin/src/*.php librenms-plugin/routes/*.php; do php -l "$f" >/dev/null || exit 1; done'
[ $failed -eq 0 ] && echo "All linters passed." || echo "SOME LINTERS FAILED."
exit $failed

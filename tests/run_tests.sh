#!/bin/bash
# run_tests.sh - the automatic tests: nothing of an installation is touched (temporary folders, fictitious data).
#   bash tests/run_tests.sh           every test that needs no database (browser tests when Playwright is there)
#   bash tests/run_tests.sh --quick   without the browser (a few seconds)
# Tests against a database (bench): BENCH_DB_TESTS=1, see bench/README.md.
# micasama - GPL-3.0-or-later
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
export PYTHONDONTWRITEBYTECODE=1
cd "$HERE/.." || exit 1
failed=0
run() {   # $1 = label, $2 = test file
  printf '  %-46s ' "$1"
  out=$(python3 -W ignore::ResourceWarning -m unittest "$2" 2>&1); code=$?
  summary=$(printf '%s\n' "$out" | grep -E '^(Ran|OK|FAILED)' | tr '\n' ' ')
  if [ $code -eq 0 ]; then echo "OK   ($summary)"; else echo "FAILED"; printf '%s\n' "$out" | sed 's/^/      /' | tail -40; failed=1; fi
}
echo "Tests"
run "privacy (no data of a real site)" tests/test_privacy.py
run "engine: foundations (contract, rules)" tests/engine/test_foundations.py
run "engine: analysis (pure functions)" tests/engine/test_analysis.py
run "engine: aggregated links" tests/engine/test_aggregates.py
run "links between switches (4 sources crossed)" tests/engine/test_cabling.py
run "loops and broadcast storms" tests/engine/test_loops.py
run "way of a loop, ring of switches" tests/engine/test_loop_path.py
run "health report of the network" tests/engine/test_network_health.py
run "faceplates (models, port names)" tests/engine/test_chassis.py
run "engine: firewalls (boxes, pairs)" tests/engine/test_firewalls.py
run "engine: UPSs (every brand, battery, phases)" tests/engine/test_ups.py
run "engine: servers, storage, Wi-Fi controllers" tests/engine/test_equipment.py
run "engine: programs watched on the servers" tests/engine/test_programs.py
run "engine: page counters of the printers" tests/engine/test_page_counters.py
run "engine: wear parts of the printers" tests/engine/test_printer_parts.py
run "alert thresholds and their preview" tests/engine/test_thresholds.py
run "NetBox catalogue (files, models)" tests/engine/test_catalogue.py
run "anonymised copy of a real network" tests/engine/test_snapshot.py
run "server tasks (requests, status, backup)" tests/server/test_tasks.py
run "security alerts and news (sources)" tests/server/test_news.py
run "loop followed every 15 seconds" tests/server/test_loop_watch.py
run "update asked from the page" tests/server/test_update.py
run "installer (shell, templates)" tests/server/test_install.py
if command -v php >/dev/null; then run "api.php (session, rights, validation)" tests/server/test_api.py
else echo "  api.php                                        skipped (php missing)"; fi
run "interface: rules (escaping, CSP, texts)" tests/ui/test_ui_static.py
if [ "${1:-}" != "--quick" ]; then
  if python3 -c 'import playwright' 2>/dev/null; then run "interface (browser, FR/EN, traps)" tests/ui/test_ui_browser.py
  else echo "  interface (browser)                            skipped (Playwright missing)"; fi
fi
[ $failed -eq 0 ] && echo "All tests passed." || echo "SOME TESTS FAILED."
exit $failed

#!/usr/bin/env bash
# Runs audit tests. Each one's output is kept in results/<name>.txt
#   scripts/audit/run.sh stale-page form-fields    these tests, at the same time
#   scripts/audit/run.sh all                       everything, about 17 minutes
cd "$(dirname "$0")" || exit 1
mkdir -p results
one() { timeout -k 10 400 node "tests/$1.cjs" > "results/$1.txt" 2>&1; local code=$?; echo "$(date +%T) $1 exit $code"; }
export -f one
run() { printf '%s\n' "${@:2}" | xargs -P "$1" -I{} bash -c 'one {}'; }
if [ "$1" = all ]; then
  all=$(ls tests | sed 's/\.cjs$//')
  run 4 $(echo "$all" | grep -v '^speed-\|^screen-\|^server\|^web-app')
  one speed-idle & idle=$!
  run 1 $(echo "$all" | grep '^server\|^web-app\|^screen-')   # a visible window or a fixed port: one at a time
  wait $idle
  run 1 $(echo "$all" | grep '^speed-' | grep -v idle)          # timings: nothing else may run
else
  run 4 "$@"
  for t in "$@"; do echo "=== $t"; cat "results/$t.txt"; done
fi

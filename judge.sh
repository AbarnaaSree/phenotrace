#!/usr/bin/env bash
# Verify PhenoTrace offline in about 15 s (plan Phase 7.3). No network, no keys.
#   ./judge.sh          steps 1-7
#   ./judge.sh --web    also the Playwright offline run (needs `npm ci` and Playwright Chromium in apps/web)
set -uo pipefail
cd "$(dirname "$0")"
start=$(date +%s)
fail=0
pass() { echo "PASS  $1"; }
bad() { echo "FAIL  $1"; fail=1; }

# 1) Relate 1.6.0 hashes, and the app's copy of the package
if (cd vendor && shasum -a 256 -c SHA256SUMS >/dev/null 2>&1); then pass "1 vendor/relate-wasm matches vendor/SHA256SUMS"
else bad "1 vendor/relate-wasm does not match vendor/SHA256SUMS"; fi
if [ ! -d apps/web/vendor/relate-wasm ]; then mkdir -p apps/web/vendor && cp -R vendor/relate-wasm apps/web/vendor/; fi
if (cd apps/web/vendor && shasum -a 256 -c ../../../vendor/SHA256SUMS >/dev/null 2>&1); then pass "1 apps/web/vendor copy verified"
else bad "1 apps/web/vendor copy does not match"; fi

skipped=""
# 2-6) seed, ontology, presets, replay, what-if: the shipped worker code in Node
if [ -f data/seed/seed-mode-a.json.gz ] || [ -f data/build/seed-mode-a.json.gz ]; then
  major=$(node -p 'process.versions.node.split(".")[0]')
  flag=""; [ "$major" -lt 23 ] && flag="--experimental-strip-types"
  (cd apps/web && node $flag --no-warnings scripts/judge.ts) || fail=1
else
  skipped=" (steps 2-6 SKIPPED: seed not committed, M0-12 open)"
  echo "SKIP  2-6 seed not committed (M0-12 open: HPO licence review). Run 'make data seed' to build it locally."
fi

# 7) the public summary recomputed from the committed per-case CSV
if [ -f benchmark/results/public/per_case.csv ]; then
  if out=$(python3 -I benchmark/recompute.py 2>&1); then pass "7 ${out##*$'\n'}"; else echo "$out"; bad "7 summary.json differs from per_case.csv"; fi
else bad "7 benchmark/results/public/per_case.csv missing"; fi

if [ "${1:-}" = "--web" ]; then
  (cd apps/web && npm run build >/dev/null && npx playwright test e2e/offline.spec.ts) && pass "web offline reload, 0 network" || bad "web offline run"
fi

echo "---- $(( $(date +%s) - start )) s, $([ $fail = 0 ] && echo "PASS$skipped" || echo FAILURES)"
exit $fail

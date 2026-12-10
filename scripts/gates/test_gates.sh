#!/bin/sh
# Proves each gate (a) fails on a violating fixture and (b) passes on the real repo.
# Failure assertions require exit code exactly 1, so a crash (exit 2/traceback) is not a "catch".
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
FIX="$HERE/fixtures"
FAILS=0
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

expect() { # expect <want-rc> <label> <cmd...>
  want=$1; label=$2; shift 2
  out=$("$@" 2>&1); rc=$?
  if [ "$rc" -eq "$want" ]; then
    echo "PASS  $label (exit $rc)"
  else
    echo "FAIL  $label: wanted exit $want, got $rc"; echo "$out" | sed 's/^/      /'
    FAILS=$((FAILS + 1))
  fi
}

PY="python3 -I"
echo "== violating fixtures must FAIL (exit 1) =="
expect 1 "license: OMIM in text + gz seed" $PY "$HERE/license_gate.py" --root "$FIX/license"
$PY "$HERE/license_gate.py" --root "$FIX/license" | grep -q 'data/seed/x.json.gz:1' \
  && echo "PASS  license: gz seed reported with file:line" \
  || { echo "FAIL  license: gz seed not reported"; FAILS=$((FAILS + 1)); }

mkdir -p "$TMP/gitrepo/data/raw" && git -C "$TMP/gitrepo" init -q
echo x > "$TMP/gitrepo/data/raw/anything.txt"
echo x > "$TMP/gitrepo/phenotype.hpoa"
echo x > "$TMP/gitrepo/mondo-base.json"
git -C "$TMP/gitrepo" add -f .
expect 1 "license: tracked forbidden files" $PY "$HERE/license_gate.py" --root "$TMP/gitrepo"
n=$($PY "$HERE/license_gate.py" --root "$TMP/gitrepo" | grep -c 'tracked by git')
[ "$n" -eq 3 ] && echo "PASS  license: all 3 tracked files reported" \
  || { echo "FAIL  license: expected 3 tracked reports, got $n"; FAILS=$((FAILS + 1)); }

expect 1 "offline: external URL in dist" $PY "$HERE/offline_gate.py" --root "$FIX/offline"
expect 1 "cds-language: banned term" $PY "$HERE/cds_language.py" --root "$FIX/cds"
expect 1 "cds-language: #1 near tied" $PY "$HERE/cds_language.py" --root "$FIX/cds_tied"
expect 1 "cds-language: banned term in the recorded agent run" $PY "$HERE/cds_language.py" --root "$FIX/cds_agent"
expect 1 "no-raw-execute: db.execute outside relateClient" "$HERE/no_raw_execute.sh" --root "$FIX/no_raw_execute"

expect 1 "license: bare OMIM word and omim.org" $PY "$HERE/license_gate.py" --root "$FIX/license_word"

echo "== allowed cases must PASS (exit 0) =="
expect 0 "license: HPO words containing the letters omim" $PY "$HERE/license_gate.py" --root "$FIX/license_ok"
expect 0 "no-raw-execute: relateClient.ts exempt" "$HERE/no_raw_execute.sh" --root "$FIX/no_raw_execute_ok"

echo "== real repo must PASS (exit 0) =="
expect 0 "license-gate (repo)" $PY "$HERE/license_gate.py"
expect 0 "offline-gate (repo)" $PY "$HERE/offline_gate.py"
expect 0 "cds-language (repo)" $PY "$HERE/cds_language.py"
expect 0 "no-raw-execute (repo)" "$HERE/no_raw_execute.sh"

if [ "$FAILS" -ne 0 ]; then echo "$FAILS assertion(s) failed"; exit 1; fi
echo "all gate assertions passed"

#!/bin/sh
# Usage: scripts/gates/no_raw_execute.sh [--root DIR]
# Exit 0 = pass or skipped (no apps/web/src), 1 = lint violation, 2 = tooling problem.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
ROOT=$REPO
if [ "${1:-}" = "--root" ]; then ROOT=$(cd "$2" && pwd); fi

if [ ! -d "$ROOT/apps/web/src" ]; then
  echo "no-raw-execute: skipped: no apps/web/src"
  exit 0
fi
ESLINT="$REPO/node_modules/.bin/eslint"
if [ ! -x "$ESLINT" ]; then
  echo "no-raw-execute: eslint not installed; run 'npm ci' at the repo root" >&2
  exit 2
fi
cd "$ROOT"
"$ESLINT" --no-config-lookup -c "$HERE/eslint.no-raw-execute.config.mjs" apps/web/src
echo "no-raw-execute: ok"

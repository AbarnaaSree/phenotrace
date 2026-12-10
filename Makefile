# PhenoTrace (plan §10). Python that reads downloaded data always runs as `python3 -I`.
SHELL := /bin/bash
PY := python3 -I
NODE_MAJOR := $(shell node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
NODE_TS := node $(if $(filter 1,$(shell [ $(NODE_MAJOR) -lt 23 ] && echo 1)),--experimental-strip-types,) --no-warnings
WEB := apps/web

.PHONY: bootstrap data seed app test-pipeline test-worker test-mcp mcp parity benchmark benchmark-dev reproduce verify-m0 e2e gates ci build-native

bootstrap:  ## verify the vendored Relate 1.6.0 package and install JS dependencies
	cd vendor && shasum -a 256 -c SHA256SUMS
	rm -rf $(WEB)/vendor/relate-wasm && mkdir -p $(WEB)/vendor && cp -R vendor/relate-wasm $(WEB)/vendor/
	cd $(WEB)/vendor && shasum -a 256 -c ../../../vendor/SHA256SUMS >/dev/null
	npm ci && cd $(WEB) && npm ci

data:  ## download the pinned sources into data/raw (sha256 + size checked)
	$(PY) pipeline/fetch_data.py

seed:  ## build the deterministic Mode A seed into data/build
	$(PY) pipeline/export_seed.py

app:  ## build the web app with the seed and serve it at http://localhost:4180 (needs make seed)
	cd $(WEB) && npm run build && npx vite preview --port 4180 --strictPort

test-pipeline:
	$(PY) -m unittest discover -s pipeline/tests -t pipeline/tests

test-worker:  ## Phase 3 exit gate: worker unit tests in Node against the vendored WASM
	cd $(WEB) && $(NODE_TS) --test scripts/worker.test.ts scripts/console.test.ts

parity:  ## Relate WASM vs benchmark/oracle.py on plan §4.3 cases (needs the seed)
	$(PY) benchmark/parity_cases.py --out data/build/parity_cases.json
	cd $(WEB) && $(NODE_TS) scripts/parity.ts

benchmark:  ## regenerate the public report from the committed per-case results and check it
	$(PY) benchmark/recompute.py
	$(PY) benchmark/export_ui_summary.py

benchmark-dev:  ## Dev split only (tuning is already frozen in benchmark/tuning*.json)
	$(PY) pipeline/export_prereg_seed.py
	PT_SEED=data/build/seed-mode-a.prereg.json.gz $(PY) benchmark/cohort.py
	$(PY) benchmark/run.py --split dev
	$(PY) benchmark/stats.py --split dev --out data/build/dev_results

reproduce:  ## re-run the frozen Test protocol from scratch on a fresh clone and compare with the committed summary
	$(PY) pipeline/export_prereg_seed.py
	PT_SEED=data/build/seed-mode-a.prereg.json.gz $(PY) benchmark/cohort.py
	$(PY) benchmark/run.py --split test --reproduce
	$(PY) benchmark/stats.py --split test --out data/build/repro
	diff <(python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));d.pop("engine_rank_ms_node");print(json.dumps(d,indent=1))' benchmark/results/public/summary.json) \
	     <(python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));d.pop("engine_rank_ms_node");print(json.dumps(d,indent=1))' data/build/repro/summary.json) \
	  && echo "reproduce: metrics identical to the committed summary"

verify-m0:  ## M0 receipts in headless Chrome -> docs/m0-receipts.json
	cd $(WEB) && npm run build && npx playwright test --config scripts/m0/playwright.m0.config.ts

e2e:
	cd $(WEB) && npm run build && npx playwright test

gates:
	$(PY) scripts/gates/license_gate.py
	$(PY) scripts/gates/cds_language.py
	sh scripts/gates/no_raw_execute.sh
	cd $(WEB) && npm run build && cd ../.. && $(PY) scripts/gates/offline_gate.py

ci: gates test-pipeline test-worker test-mcp parity e2e
	./judge.sh

mcp:  ## run the PhenoTrace MCP server on stdio (needs make seed); see mcp/README.md
	node --experimental-strip-types mcp/server.ts

test-mcp:  ## drive the MCP server over stdio like a client: every tool, write refusal, error results
	node --test mcp/server.test.ts

build-native:
	@echo "The native Relate CLI demo is not built in this submission; the agent interface is mcp/ (make mcp)."

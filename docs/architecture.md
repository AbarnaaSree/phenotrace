<!-- Type: Explanation -->
# Architecture

- **Status:** Live
- **Last reviewed:** 2026-12-10

PhenoTrace has no server. A deterministic ETL turns pinned public sources into one gzip seed. The browser loads that
seed into Relate (WASM) inside a dedicated worker and answers every question with Cypher.

```mermaid
flowchart LR
  subgraph build["Build time (pipeline/, python3 -I)"]
    S[hp.json, phenotype.hpoa, genes_to_disease.txt<br/>pinned in sources.lock.json] --> E[export_seed.py]
    E --> SEED[seed-mode-a.json.gz + manifest.json]
  end
  subgraph browser["Browser (apps/web)"]
    UI[React UI] -- RPC --> W[relate.worker.ts]
    W --> EN[engine.ts]
    EN --> RC[relateClient.ts<br/>the only caller of execute]
    RC --> R[(Relate 1.6.0 WASM<br/>OPFS store)]
    SW[sw.js] -. offline cache .- UI
  end
  SEED -->|fetch once, SHA-256 checked| W
  subgraph check["Verification"]
    O[benchmark/oracle.py] <-->|parity| EN
  end
```

## Boot

1. The worker takes the `pt-store` Web Lock and holds it. The winning tab opens
   `opfs://pt_<etl>_<mode>_<hash8>`; any other tab seeds an in-memory copy (D3).
2. If `:SeedMeta {complete: true}` matches the manifest hash, the store is warm and ready.
3. Otherwise the worker downloads the seed and checks its hash. It then applies the ontology and the full-text index
   in auto-commit mode, because Relate refuses data writes in a transaction that has made schema updates. It writes
   phenotypes and `IS_A` in transaction 1, then diseases, edges, genes and `:SeedMeta` in transaction 2.

## Ranking and explanation

`engine.ts` runs Query 2 over every candidate, so pessimistic ranks and tie groups are exact (D11), and displays the
first 10. Why lanes come from the witnesses Query 2 returned, plus Query 3 for the paths. Replay checks that
`baseline + Σ deltas + Σ penalties` equals the score. What-if uses the Relate transaction on the same handle; Discard
is a rollback, verified by a ranking digest.

## Verification layers

- `make parity` compares the shipped worker code against `oracle.py`, which implements §5 directly.
- `make test-worker` covers the seed, a poisoned transaction, rollback, timeouts and replay in Node over the same
  WASM.
- `make e2e` drives the real app in Chrome, including an offline reload with zero network requests.
- `./judge.sh` combines the above into a 15 s offline check.

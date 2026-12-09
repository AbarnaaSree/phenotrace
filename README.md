<!-- Type: Reference -->
# PhenoTrace

Rank rare diseases from observed and ruled-out phenotypes, fully offline in your browser, with every step of the
score traceable through the HPO graph.

**Research use only — not for diagnosis.**

- **Status:** Live (Tier 1). The hosted demo and the committed seed are held until the HPO licence review (M0-12) is
  done. See [the data licences](THIRD_PARTY_LICENSES.md).
- **Last reviewed:** 2026-12-10
- **Tested in:** Chrome only. Safari and Firefox are untested.

## Verify in 15 seconds

```bash
make bootstrap        # verify the vendored Relate 1.6.0 WASM and install JS dependencies
make data seed        # download the pinned sources (checked by SHA-256) and build the Mode A seed
./judge.sh            # offline after this point: hashes, seed, ontology, presets, replay, what-if, results
```

`./judge.sh` ran in 6 s on the build machine (all 7 steps PASS). Without a seed it still checks the hashes and the
benchmark recomputation, and it labels steps 2–6 as skipped rather than passed. Add `./judge.sh --web` to also run
the Playwright offline reload.

## Proof: what the benchmark measured

This is the frozen, pre-registered Test run (tag `prereg-v1`): Mode A, Regime B (synthetic coarsening, the
pre-registered primary regime), 2,727 published case reports from 353 papers. Rank is the pessimistic rank: ties
count against the system. Each value has a paper-clustered bootstrap 95% CI.

| System | R@1 | R@10 | MRR@10 |
|---|---|---|---|
| PhenoTrace (Relate WASM) | 14.2% (9.4–22.0) | 35.5% (25.5–48.8) | 0.202 |
| B1 exact-term overlap | 6.7% (4.5–9.1) | 27.5% (21.3–32.9) | 0.128 |
| B3 BM25 over labels | 21.5% (14.2–28.2) | 52.2% (41.8–60.7) | 0.300 |
| B4 Resnik best-match average | 22.8% (18.2–27.7) | 59.1% (50.4–66.6) | 0.340 |

Mode A is retrieval against Orphanet expert profiles on published case reports; we cannot rule out that curators used
the same papers.

**Verdict under the pre-registered rule: worse than B4.** The primary contrast R@1(PhenoTrace) − R@1(B4) is −8.7
points (95% CI −14.6 to −1.8). PhenoTrace beats exact-term overlap and trails both text retrieval (B3) and classic
semantic similarity (B4). [The full report](benchmark/results/public/summary.md) also covers Regime A, gene recall,
optimistic ranks and the breakdown by whether a paper is cited in HPOA. To recompute it from the per-case CSV, run
`make benchmark`.

An exploratory analysis on the Dev split only, run after the Test run, explains most of the gap. See the
[limitations](docs/limitations.md).

## What it does

1. You enter the findings you observed and the findings you ruled out, or pick one of six presets.
2. Your browser loads the HPO graph (19,894 terms) and 4,355 Orphanet rare diseases into
   [Relate](https://www.npmjs.com/package/@relate/relate-wasm) running as WebAssembly in a worker. It stores them in
   OPFS and makes no server calls. After the first visit, a service worker serves the app offline.
3. A Cypher query ranks every disease with at least one matching finding (Query 2 in `db/queries/02_rank.cypher`).
4. **Why** draws the connected context as a graph: each finding follows its `IS_A` path through HPO to the disease
   annotation it matched, and every lane converges on the disease, weighted by what it added. The lanes plus the
   ruled-out penalties replay to the exact score.
5. **What-if** opens a Relate transaction, flips a finding between present and ruled out, re-ranks, and then either
   discards (rollback, with a digest check that the ranking is identical) or keeps the change.

Each disease lists its **associated** genes from Orphanet. These are associations, not causal claims.

## Use it from an AI agent (MCP)

The same engine, seed and Cypher run behind an MCP server, so an agent such as Claude Code can work a case the way a
researcher would: map plain words to HPO terms, rank, read the `IS_A` paths behind the top scores, ask the graph which
finding would best separate the leaders, and test that finding inside a Relate transaction that is always rolled
back.

```bash
make mcp        # stdio MCP server; Claude Code picks it up from .mcp.json in the repository root
make test-mcp   # drives the server as a client: every tool, the work_case prompt, rollback, write refusal
```

In [a recorded two-turn run](docs/agent/transcript.md), Claude Code got the featured published case in plain words
and no list of steps. It chose 19 tool calls: mapped the words to HPO, ranked, read the `IS_A` paths behind the top
two scores, asked the graph which findings would raise each leader, and tested the two strongest in rolled-back
what-ifs. It then asked one question (is the upper jaw described?). Told that the report does not say, it kept the
finding out of both lists ("not mentioned is not the same as ruled out") and called the case an unresolved near-tie.
One case is an illustration, not evidence of accuracy; the benchmark above is. Setup and the tool list are in
[the MCP guide](mcp/README.md).

## How the score works

The score is a LIRICAL-inspired ontology likelihood score (plan §5). Each present finding contributes
`ln(q / ε_miss)`, where `q` is the best of these matches:

- an exact match: the disease is annotated to the finding;
- an ancestor match, discounted by hops and branching;
- a descendant match, within 3 hops;
- an explicit disease exclusion.

Each ruled-out finding subtracts `ln(1 − F) − ln(1 − b)` when the disease frequently has that feature. Parameters:
`ε_miss = 0.01`, `ε_excl = 1e-5`. γ = 0.8 was chosen on Dev only.

Known approximations:

- The ancestor rule is a one-level LIRICAL approximation, extended with hop decay.
- The descendant match is capped at 3 hops.
- Annotations are treated as independent.
- `ic(o)` sits in the per-case baseline, so it changes the absolute score but not the ranking.

## Engineering receipts (headless Chrome, measured)

These come from [the M0 receipts](docs/m0-receipts.json):

- Cold boot to ready: 3.7 s. That covers the download, the hash check and seeding two transactions into OPFS.
- Warm reload to first ranking: 1.9 s.
- Ranking: p50 97 ms and p95 224 ms over 31 cases. With three broad ruled-out terms, p95 is 197 ms.
- Search: warm p95 4 ms.
- A second tab seeds an in-memory copy and keeps working.

Parity: the shipped worker code (Relate WASM) and the stdlib reference scorer `benchmark/oracle.py` agree on all
215 parity cases, comparing scores to within 1e-9, witnesses, tie groups and pessimistic ranks. They also give
identical gold ranks on all 1,508 Dev inputs.

## Presets

The six presets are published case profiles chosen from the **Dev** split for the demo, never from Test. Each target
sits in the top 3 and is not tied, and in three of them the ruled-out findings lift the target. They demonstrate the
interface; they are not evidence.

## Repository layout

| Path | What |
|---|---|
| `pipeline/` | Deterministic ETL from pinned sources (`sources.lock.json`) to the columnar seed |
| `db/` | Ontology (Ontology Graph Spec 1.2.0) and the Cypher queries |
| `apps/web/` | Vite and React app; `src/worker/` holds the Relate worker and engine |
| `benchmark/` | Pre-registration, cohort, oracle, baselines, statistics, public results |
| `contracts/` | Seed schema and worker RPC contract |
| `mcp/` | MCP server for AI agents over the same engine (no SDK dependency) |
| `scripts/gates/` | CI gates: licence, offline, language, no raw execute |
| `docs/` | Plan, M0 receipts, architecture, limitations |

## Make targets

| Target | Purpose |
|---|---|
| `make bootstrap` | Verify the vendored WASM and install JS dependencies |
| `make data seed` | Download the pinned sources and build the seed |
| `make test-pipeline test-worker` | ETL rule tests and worker unit tests (Node, real WASM) |
| `make mcp test-mcp` | Run the MCP server for agents; drive it over stdio in a test |
| `make parity` | Relate WASM vs `oracle.py` on the plan §4.3 cases |
| `make e2e` | Playwright at 1440 and 1280 px, including the offline reload |
| `make verify-m0` | M0 receipts in headless Chrome |
| `make benchmark` | Recompute the public report from the committed per-case CSV |
| `make reproduce` | Re-run the frozen Test protocol from scratch and compare |

The native Relate CLI demo and Mode B (local, OMIM) are not built.

## Licences

The code is under the MIT licence. Data licences, attribution and the changes made are in
[the third-party licences](THIRD_PARTY_LICENSES.md).

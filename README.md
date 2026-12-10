<!-- Type: Reference -->
# PhenoTrace

The HPO rare-disease graph, running in Relate inside your browser tab with no server. Rank diseases from the findings
you observed and the ones you ruled out, trace every score along its `IS_A` paths, test a what-if inside a
transaction that rolls back, and let an AI agent work out which unrecorded finding would change the answer.

**Live demo:** https://abarnaasree.github.io/phenotrace/ (Chrome; it runs entirely in the tab, with no server). Press
**Play the demo** for a hands-free, 40-second walk-through on the real graph: a case, Why, a what-if that rolls back,
the Cypher, and the agent replay.

**Research use only — not for diagnosis.**

![Real app, Mode A, warm reload: a published case profile is picked, the ranking appears with the paper's disease at
rank 2, then Why draws each finding's IS_A path to the disease](docs/media/demo.gif)

*Real app, Mode A, recorded from a local build (about 9 s).*

- **Status:** Live at https://abarnaasree.github.io/phenotrace/ and locally. The seed is committed at `data/seed/`; see [the data licences](THIRD_PARTY_LICENSES.md).
- **Last reviewed:** 2026-12-10
- **Tested in:** Chrome only. Safari and Firefox are untested.

## What the graph lets an agent do

On one published case report, the ranking puts Wolf-Hirschhorn syndrome (7.93) and Nager syndrome (7.82) in a
near-tie. An agent with the six PhenoTrace tools made 19 calls on the graph, then asked one question: does the report
describe the upper jaw? It found that answer by asking the graph which unreported findings separate the leaders, then
testing each one in a what-if that rolls back. If the upper jaw is underdeveloped, Nager leads at 11.89; if it is
normal, Nager falls to 6th. The report does not say, so the agent left the case open rather than guess.
[The full run](docs/agent/transcript.md) is in the repository, and the app replays it with no key (step 5, Agent).

## How it uses Relate

A researcher has findings that were seen and findings that were ruled out, and wants to know which rare diseases fit
and why. The answer lives in the relationships: a finding counts towards a disease when an `IS_A` path links it to
one of that disease's annotated findings.

### Mode

A persistent store in the browser. Relate 1.6.0 (WebAssembly, in a worker) opens
`opfs://pt_<etl version>_<data mode>_<seed hash>` in the browser's origin-private file system. Private windows
without OPFS get an in-memory copy. The MCP server and `./judge.sh` load the same seed into an in-memory store in
Node. ("Mode A" elsewhere in this README names the data set, Orphanet expert profiles, not a Relate mode.)

### Why this mode

The graph is built once and stays on the device, so later visits open it with no download and no network, and the
case you type stays in the tab. The one exception is live agent mode, which you turn on with your own key: it sends
your prompt and the tool results to the Anthropic API. Naming the store by the seed hash means a new data build gets
a new store and old ones are deleted.

### What the graph models

- `(:Phenotype)-[:IS_A]->(:Phenotype)`: the HPO tree, 19,894 terms.
- `(:Disease)-[:HAS_PHENOTYPE {freq}]->(:Phenotype)` and `(:Disease)-[:EXCLUDES_PHENOTYPE]->(:Phenotype)`:
  4,355 Orphanet diseases and their expert-curated profiles.
- `(:Disease)-[:ASSOCIATED_GENE]->(:Gene)`: gene associations, shown as associations, never as causes.
- `(:Case)-[:OBSERVED|EXCLUDED]->(:Phenotype)`: your case is written into the graph, and the ranking query starts
  from it.

The schema is declared in [`db/phenotrace.ontology.yaml`](db/phenotrace.ontology.yaml). The ranking, explanation,
what-if, search and case queries are in [`db/queries/`](db/queries/); seeding and the agent tools build a few more
inline (`apps/web/src/worker/seed.ts`, `apps/web/src/worker/engine.ts`, `mcp/tools.ts`).

### Where the data lives

The seed is committed at `data/seed/seed-mode-a.json.gz` (1.7 MB, HPO content as published). The app writes the
Relate store from it to OPFS on first load (65 files, about 42 MB, under `relate/pt_<etl version>_<data mode>_<hash>`).
The boot panel names that folder and its size and says whether this load seeded it or reopened it; open Chrome
DevTools, then Application, then Storage, to inspect it. `make data seed`
rebuilds the seed byte-for-byte from the pinned sources. See [the data licences](THIRD_PARTY_LICENSES.md).

## Verify offline in seconds

```bash
make bootstrap        # verify the vendored Relate 1.6.0 WASM and install JS dependencies
./judge.sh            # offline after this point: hashes, seed, ontology, presets, replay, what-if, results
make app              # build the app and open http://localhost:4180: pick a preset, then press Why
```

You need Node 22.6 or later and Python 3. The seed is committed, so nothing is downloaded. To rebuild it from the
pinned sources instead, run `make data seed`; it writes `data/build/seed-mode-a.json.gz`, whose SHA-256 matches
`data/seed/manifest.json`.

`./judge.sh` ran in 6 s on the build machine (all 7 steps PASS). Without a seed it still checks the hashes and the
benchmark recomputation, and it labels steps 2–6 as skipped rather than passed. Add `./judge.sh --web` to also run
the Playwright offline reload.

If `make data` fails with `CERTIFICATE_VERIFY_FAILED` (macOS with the python.org installer), point Python at a CA
bundle and run it again: `export SSL_CERT_FILE=$(python3 -m certifi)`, or run `Install Certificates.command` from
the Python folder in Applications.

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
6. **Graph** is a Cypher console on the same in-tab graph. Relate's `db.classify` runs first: reads run read-only;
   anything else (writes, schema changes) runs inside a transaction that is always rolled back, and node,
   relationship, index and constraint counts before and after prove it. Results show as a graph you can pan, zoom
   and expand node by node, as a table, and as the plan Relate chose (for example the range index it seeks).
7. **Agent** lets Claude work a case with the six MCP tools, each one running on the graph in your tab. Replay needs
   no key; live mode uses your own Anthropic key ([Agent in the app](#agent-in-the-app-bring-your-own-key)).

Each disease lists its **associated** genes from Orphanet. These are associations, not causal claims.

## Screenshots

Real app, Mode A, Chrome at 1440 px wide, after the data loaded.

| | |
|---|---|
| ![Graph console: the ORPHA:245 neighbourhood drawn as a graph, Nager syndrome in the middle with its findings and its gene SF3B4, Cleft palate selected with its properties in the side panel; classify r, ran read-only, 30 rows in 2.3 ms](docs/media/06-graph-console.png) | ![Agent replay: the agent's ranking table, why each disease scores, the two what-if tests on the upper jaw and on head size, and its one question back](docs/media/08-agent-replay.png) |
| Graph console on the Relate graph in the tab | The agent's question, from 19 tool calls on the graph |
| ![Why for the top disease: each finding's IS_A path to the disease annotation it matched, every lane converging on Wolf-Hirschhorn syndrome, and the score adding up exactly](docs/media/01-why-swimlanes.png) | ![A write in the console: classify rw, ran in a transaction and rolled back; node, relationship, index and constraint counts are the same as before](docs/media/07-graph-rollback.png) |
| Why: the connected context behind one score | A write, rolled back, with the counts as proof |
| ![Case view: a published case profile with 5 findings and 8 ruled out, and the ranked diseases with tied ranks shown as =4](docs/media/02-case-ranking.png) | ![What-if: a Relate transaction is open (classify: w), one finding has been flipped to ruled out and the ranking has moved](docs/media/03-whatif-rollback.png) |
| Case and ranking | What-if inside a transaction |
| ![The app after an offline reload: the top bar reads Network since ready: 0, device offline, and the ranking still works. The browser was set offline by Playwright; DevTools is not in the picture](docs/media/05-offline.png) | ![Proof modal: the frozen Test results for PhenoTrace and the three baselines, the pre-registered contrast and the Mode A sentence](docs/media/04-proof.png) |
| Offline reload | Proof |

## Relate 1.6 features used

| Feature | Where |
|---|---|
| Case-in-graph ranking: Query 2 walks `IS_A` from the case's findings | [`db/queries/02_rank.cypher`](db/queries/02_rank.cypher) |
| Transaction what-if: `begin` / `rollback` / `commit`, digest check after rollback | [`apps/web/src/worker/engine.ts`](apps/web/src/worker/engine.ts), [`db/queries/05_flip.cypher`](db/queries/05_flip.cypher) |
| Ontology Graph Spec 1.2.0 applied in the browser | [`db/phenotrace.ontology.yaml`](db/phenotrace.ontology.yaml) |
| `db.classify` badge (r for reads, w for the flip) | [`apps/web/src/worker/relateClient.ts`](apps/web/src/worker/relateClient.ts) |
| Cypher console: classify first, read-only reads, writes and schema changes rolled back, the plan, `db.schema.visualization()` | [`apps/web/src/worker/console.ts`](apps/web/src/worker/console.ts), [`apps/web/src/features/graph/`](apps/web/src/features/graph/GraphView.tsx) |
| In-app agent: the MCP tools run in the browser worker | [`apps/web/src/worker/agentTools.ts`](apps/web/src/worker/agentTools.ts), [`apps/web/src/features/agent/`](apps/web/src/features/agent/AgentView.tsx) |
| Full-text search, `db.index.fulltext.queryNodes` | [`db/queries/08_search.cypher`](db/queries/08_search.cypher) |
| OPFS store, two-transaction seed with a `:SeedMeta` marker, Web Lock | [`apps/web/src/worker/seed.ts`](apps/web/src/worker/seed.ts), [`apps/web/src/worker/relate.worker.ts`](apps/web/src/worker/relate.worker.ts) |
| Service worker for offline reload | [`apps/web/public/sw.js`](apps/web/public/sw.js) |
| Local only: MCP server for agents over the same engine | [`mcp/`](mcp/README.md) |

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

## Agent in the app (bring your own key)

Step 5, **Agent**, has two modes.

- **Replay a recorded run (no key).** The words are those of [the recorded run](docs/agent/transcript.md); its 19
  tool calls are re-run in your tab, so every result you see is computed live. No network.
- **Live, with your Anthropic key.** Open the **Live, with your Anthropic key** tab, paste a key from the
  [Claude Console](https://platform.claude.com/), and press **Run** on the prefilled case (or type your own).

| | |
|---|---|
| Provider | Anthropic, Claude Messages API, called from the browser |
| Model | `claude-opus-5-5` by default; `claude-sonnet-5-5` and `claude-haiku-5-5` in the menu |
| Where the key goes | The **Anthropic API key** field in step 5. It is held in the page's memory only: never stored, never logged, gone on reload |
| What leaves the tab | Your messages, the tool results and the key, to `https://api.anthropic.com` only (the page's CSP allows no other origin). The graph and every tool call still run in the tab |
| Cost | Billed to your key. The recorded case took 19 tool calls over a few model turns |

The tools are exactly the MCP server's ([`mcp/tools.ts`](mcp/tools.ts)): `graph_query` refuses anything Relate
does not classify as a read, and `what_if` always rolls back. Model text is not checked by the app; the tool results
are. The rest of the app never touches the network, and the offline tests run with live mode unused.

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

An exploratory analysis on the Dev split only, run after the Test run, points at the ruled-out penalty rather than
the graph walk: with every ruled-out finding removed, Dev R@1 rises from 25.6% to 40.5% (Regime A). It is not a
pre-registered result and is not claimed from this Test run. See the [limitations](docs/limitations.md).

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

These come from [the M0 receipts](docs/m0-receipts.json), measured on a local build. The hosted demo's cold load
took about 6.5 s, because it downloads the seed and the WebAssembly over the network first.

- Cold boot to ready: 3.8 s. That covers the download, the hash check and seeding two transactions into OPFS.
- Warm reload to first ranking: 1.8 s.
- Ranking: p50 97 ms and p95 224 ms over 31 cases. With three broad ruled-out terms, p95 is 197 ms.
- Search: warm p95 4 ms.
- A second tab seeds an in-memory copy and keeps working.

Parity: the shipped worker code (Relate WASM) and the stdlib reference scorer `benchmark/oracle.py` agree on all
215 parity cases, comparing scores to within 1e-9, witnesses, tie groups and pessimistic ranks. They also give
identical gold ranks on all 1,508 Dev inputs.

The frozen benchmark scored the pre-registered seed file, which stores the derived values (information content,
ancestor sets) precomputed; the shipped seed leaves them out and the app computes them on load. The scoring inputs
are the same: the reference scorer derives identical values on all 19,894 terms, and parity passes on both files.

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
| `mcp/` | MCP server for AI agents over the same engine (no SDK dependency); the in-app agent reuses its tools |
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

## Reused code and AI use

- Relate is the published `@relate/relate-wasm` 1.6.0 package, vendored in `apps/web/vendor/relate-wasm/` and
  checked against `vendor/SHA256SUMS` by `make bootstrap`. Everything else in this repository was written for
  PhenoTrace; npm and Python dependencies are listed in the lockfiles.
- AI use: the code, tests and documentation were written with substantial help from Claude Code (Anthropic). The
  benchmark protocol was frozen before the Test split was scored, and the gates and tests in CI check the result.

## Licences

The code is under the MIT licence. Data licences, attribution and the changes made are in
[the third-party licences](THIRD_PARTY_LICENSES.md).

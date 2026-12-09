# PhenoTrace v3.1 — Phase-by-Phase Build Plan (Ready to Build)

> **Supersedes:** `phenotrace_master_spec.md` (v2). Where the two disagree, this document wins.
> **v3.1 (2026-12-09 evening):** review fixes applied: score ties (D11), Mode A leakage statement (D12), service
> worker for offline (D13), associated vs causal genes (D14), Mode A without Mondo (D15), HPO licence check, layperson
> search, 0/b pooling, and a dated schedule with a cut line (§S). Change log in Appendix F.
> **Basis:** the 5-member adversarial council audit (2026-12-09) plus a verification run of every core query in this
> plan on the real `@relate/relate-wasm@1.6.0` binary and the real upstream files (HPO `2026-09-01`, HPOA `2026-09-02`).
> The harness is in `~/phenotrace_v3_verify/` (`node verify.mjs A` or `B`; set `PT_DATA` to the folder holding the
> four upstream files). Every number marked **measured** came from that run (Node 26, Apple silicon, in-memory store).
> Anything marked **M0** is not yet proven and is a Phase 1 gate.
> **Scope:** Research Use Only. Ranks published phenotype profiles against an ontology knowledge graph. Not a medical
> device, not clinical decision support, no PHI.

---

## 0. The product in one paragraph

A judge opens one URL. With the network off, the browser loads 19,894 HPO terms and about 4,350 Orphanet rare diseases
(exact count from the Phase 2 run) into
Relate 1.6 (WASM, persisted in OPFS). They pick a published case made of vague, generalist-style findings plus findings
that were ruled out. PhenoTrace ranks the diseases by walking the HPO `IS_A` hierarchy in Cypher, and shows the exact
path from each finding to each matched disease and gene. Then they open a **real Relate transaction**, flip one finding
from "present" to "ruled out" in the graph, watch the ranking move, and press **Discard**: `db.rollback()` puts the
graph and the ranking back exactly. Every number on screen can be replayed from the paths shown.

**The three things that win** (everything else in this plan serves them):
1. **Load-bearing graph:** the ranking query reads the case *from the graph* (`(:Case)-[:OBSERVED|EXCLUDED]->`), so the
   transaction demo is real, not a parameter swap.
2. **Explainable to a non-MD in 10 seconds:** plain-English labels on every chip, one witness path per finding, no
   hairball.
3. **Receipts:** a 15-second offline `./judge.sh`, an Ontology Graph Spec 1.2.0 document applied in the browser, and
   an honest benchmark where the SQL twin is a correctness check, not a fake opponent.

---

## 1. Decisions locked for v3 (do not re-open without a measurement)

| # | Decision | Why | Rejected alternative |
|---|---|---|---|
| D1 | **Hosted demo = Mode A only** (Orphanet CC-BY, `N_D` ≈ 4,350, exact count from Phase 2).
 README, GIF, video and `./judge.sh`
lead with Mode A numbers. Mode B (with OMIM, `N_D ≈ 10,693`) is the local `make reproduce` track, labeled as such. |
The judged artifact is the hosted one; Mode B numbers on a Mode A screen read as fake. | Leading with 10,753 diseases (v2). |
| D2 | **The ranking query reads the case from the graph.** Presets and chip edits
write `(:Case)-[:OBSERVED|EXCLUDED]->(:Phenotype)`; Query 2 takes only `$caseId`. | Makes Stop 3's `db.begin()/rollback()`
 genuinely change what Cypher traverses. Measured: flip inside TX changes top-3, rollback restores it and the edge counts.
  | `$obsIds` arrays (v2): the TX would be a dead write. |
| D3 | **Storage:** the tab that wins `navigator.locks` (`ifAvailable: true`) opens OPFS **writable**;
 case profiles persist across reloads; what-if runs as a TX on that same handle. Any other tab opens an in-memory copy
  (Mode A seed measured at 3.2 s) and shows "Open in another tab: this tab is a temporary copy." | Case edges must be writable for D2.
   One code path, no subgraph copying. | All tabs read-only + per-tab copy of a "candidate subgraph" (council option):
   ranking needs all diseases, so the copy is the whole graph anyway. |
| D4 | **Ontology Graph Spec 1.2.0 runs in the browser and natively.** `new RelateDb(false, 'ontology', {maxTraversalDepth: 50})`.
Measured: 41 constraints created, 12 skipped (aliases are descriptive), the full Mode A seed loads under the constraints.
 | WASM supports it (v2 said native-only, which was wrong). Oskar Hane co-authored the spec. | Stub `db/ontology.json` native check (v2). |
| D5 | **Scoring = the formula in §5.** IC is used as information, never as an eligibility gate. | v2's `ic > 2.5` gate
returned 0 rows for seizure, intellectual disability, hypotonia, global developmental delay. | Any IC cutoff on observed terms. |
| D6 | **Displayed numbers = log-likelihood score and relative weight among shown diseases.** Never "probability",
never "diagnosis", never "patient". | FDA 2022 CDS framing; top-K softmax is not a posterior. | `P(d | O, E)` (v2). |
| D7 | **Stop 2 = witness swimlanes**, one row per finding. Full sub-DAG is an optional `elkjs` view. |
 A custom SVG DAG in 600–760 px is a hairball. | Hand-written layered SVG (v2). |
| D8 | **Three primary stops:** Case → Why → What-If. Benchmarks live in a top-bar "Proof" modal and the README.
 | Focus. | Four stops (v2). |
| D9 | **No SQL accuracy contest.** `oracle.py` is the parity oracle; a DuckDB port of the same math (B2)
 is Tier 3 and, if built, must tie per case. The comparison with SQL is on workflow (paths, transactions,
  offline browser, schema enforcement), never accuracy. | A faithful SQL port of the same math must tie.
  Claiming otherwise is a strawman. | B2 as headline competitor (v2). |
| D10 | **Cut:** browser raw `phenotype.hpoa` dropzone, `relate push --dry-run`, the WAL tail demo, PyTorch dense retrieval,
 4th stop. Optional appendix only: one `native/demo_cli.sh` with `import --graph-type` + `serve --mcp stdio`.
 | Junior bandwidth goes to the three winning things. | Feature bingo (v2 §7). |
| D11 | **Ties are ties.** Metrics use the **pessimistic rank** (1 + number of other diseases with score ≥ gold).
The UI shows tied diseases with a shared rank (`=3`) and a "tied with N others" note. Presets must have their target **untied**.
 | Measured on Mode A: hallmark case has only **2 distinct scores in its top 10**; the tie group at rank 10 has 9 members,
  the largest has 194. Ordering by ID turned that into fake ranks. | `ORDER BY score DESC, canonical_id` as the rank (v3). |
| D12 | **Mode A has no citation-based leakage control, and says so.** All 116,471 Orphanet `P` rows cite `ORPHA:`,
never a PMID, so PMID masking removes nothing in Mode A. Mode A results are labeled "retrieval against Orphanet expert profiles;
 overlap with source papers cannot be ruled out". Leakage analysis (masking, cited vs uncited) is Mode B only. | Measured.
 | Calling the Mode A split "direct-citation-disjoint" as if it controlled leakage. |
| D13 | **A service worker makes offline real.** `sw.js` caches the app shell, wasm and seed (cache-first, versioned
by the manifest hash). The network counter counts only requests that reach the network **after `ready`**. | Without it,
an offline reload fails at the page request before OPFS is reached; M0-10 and the video opening would both fail. | Relying on the HTTP cache. |
| D14 | **Genes are "associated", not "causal".** Edge is `ASSOCIATED_GENE {assoc_type}`; UI says "associated genes".
 Stretch: parse Orphanet `en_product6.xml` and mark `assoc_type = 'disease-causing'` for the disease-causing association
 types; only those may be called causal. | Measured: all 8,423 Orphanet rows in `genes_to_disease.txt`
 have `association_type = UNKNOWN`; Orphanet mixes causal, candidate and susceptibility genes. | `CAUSED_BY_GENE` (v3). |
| D15 | **Mode A does not use Mondo.** Canonical ID = `ORPHA:*`, display name = the Orphanet name in HPOA.
Mondo is used only in Mode B (OMIM↔ORPHA merge) and in the benchmark to map gold labels. | Simpler, and the
harness and spec disagreed (harness used MONDO IDs and labels). | Mondo canonical IDs in Mode A. |

---

## 2. Team, ownership and dependency graph

| Engineer | Owns | Never touches without review |
|---|---|---|
| **A — Data & Science** | `pipeline/`, `benchmark/`, license gates, preset curation | worker internals |
| **B — Engine** | `apps/web/src/worker/`, `db/`, `native/`, `judge.sh`, Relate vendoring, query perf | UI components |
| **C — Product & UI** | `apps/web/src/` UI, design system, tour, Playwright e2e, video | Cypher text |

Shared contracts (frozen at end of Phase 1, changed only by PR with all three reviewing):
`contracts/seed.schema.json`, `contracts/worker-rpc.ts`, `db/queries/*.cypher`, `db/phenotrace.ontology.yaml`.

```mermaid
flowchart LR
  P0[Phase 0 Setup] --> P1[Phase 1 M0 gate]
  P1 --> P2[Phase 2 Data pipeline A]
  P1 --> P3[Phase 3 Worker and store B]
  P1 --> P5[Phase 5 UI shell C]
  P2 --> P4[Phase 4 Scoring parity A+B]
  P3 --> P4
  P4 --> P5b[Phase 5 UI wired C]
  P4 --> P6[Phase 6 Benchmark A]
  P4 --> P7[Phase 7 Native and judge.sh B]
  P5b --> P8[Phase 8 Hardening all]
  P6 --> P8
  P7 --> P8
  P8 --> P9[Phase 9 Ship]
```

Every phase ends with an **exit gate**: a command or test that passes in CI. A phase is not done because the code exists.

---

## §S. Schedule and cut line (deadline: Fri 11 Dec 18:00 PST = **Sat 12 Dec 07:30 IST**)

The full plan is 2-3 weeks of work. The schedule below fits the deadline by building **Tier 1** only. Tier 2 is done
only if Tier 1 is green early. Nothing in Tier 3 is built before the deadline.

| When (IST) | A — Data & Science | B — Engine | C — Product & UI |
|---|---|---|---|
| **Wed 9 Dec → 01:00** | `sources.lock.json` with hashes; start Phase 2 ETL | Phase 0 (vendored wasm + SHA-256 check); Chrome M0-2/3/5/7/10/13 | Repo, design tokens, shell, mock `worker-rpc` |
| **Thu 10 Dec 09:00-23:00** | ETL → `seed-mode-a.json.gz`; `oracle.py`; cohort counts (are there ≥ 150 uncited papers?); `PREREGISTRATION.md` tagged | Worker boot, seed, Query 1/2/3, case writes, what-if,
`sw.js` | Stops 1-3 wired to the real worker; ties display; boot states |
| **Fri 11 Dec 09:00-19:30** | One frozen Mode A benchmark run (B1, B3, B4, ours); limitations | `judge.sh`; GitHub Pages deploy; offline check on the deployed URL | Playwright offline e2e at 1440 and
1280; tour; README |
| **Fri 11 Dec 19:30** | **Code freeze (T-12 h)** | | |
| **Fri 19:30-23:30** | Check every number in README/Devpost against receipts | Fresh-clone `judge.sh` | Video, GIF, screenshots, Devpost form |
| **Fri 11 Dec 23:30** | **Submit on Devpost** | | |
| **Sat 12 Dec 06:30** | Incognito check of the live URL, repo and video | | |

**Tier 1 — must ship:** Mode A seed; worker with OPFS, Web Lock and service worker; Query 1/2/3; case stored in the
graph with a real `begin()/rollback()`; swimlanes; replay check; ties shown honestly; `oracle.py` parity on presets +
200 generated cases; pre-registration; Mode A benchmark (B1, B3, B4) with paper-clustered bootstrap CIs; licence and
wording gates; `judge.sh` (without signature step); offline Playwright at 1440 and 1280; README; video.

**Tier 2 — only if Tier 1 is green by Fri 12:00 IST:** native CLI parity and `native/demo_cli.sh` (MCP); `elkjs`
"Full graph" view; Mode B local benchmark with masking; permutation test; axe-core and the 1024 viewport.

**Tier 3 — cut before the deadline:** DuckDB B2 port (`oracle.py` already checks parity); Safari/Firefox; 20x <!-- line truncated in source photo; Appendix F lists Tier 3 as: signature check, DuckDB B2, Safari/Firefox, 20× cold boot, Java LIRICAL, temporal track -->

---

## Phase 0 — Repository, pins and guardrails (all three)

**Deliverables**
1. Repo skeleton (§10 layout). `.gitignore`: `data/raw/`, `data/build/`, `data/*mode_b*`, `benchmark/results/private/`.
2. **Vendored Relate 1.6.0**: `vendor/SHA256SUMS` and the `@relate/relate-wasm-1.6.0.tgz` contents under
   `apps/web/vendor/relate-wasm/`, checked by hash in `make bootstrap`; the CLI (Tier 2) fetched by
   `scripts/get-relate-cli.sh` with hash check. No npm registry dependency for Relate. Signature verification
   (`SHA256SUMS.sig`, `allowed_signers`) is Tier 3.
3. **Pinned data manifest** `pipeline/sources.lock.json`: dated release URL + SHA-256 + byte size for each input. Use
   `.../hp/releases/2026-09-01/hp.json`, the HPOA file whose header says `#version: 2026-09-02`, a tagged Mondo release
   (not `master`), and a tagged `phenopacket-store` release. `fetch_data.py` refuses any hash mismatch.
4. **CI guardrails from day one** (GitHub Actions):
   - `license-gate`: fails on `OMIM:\d|OMIMPS:` (case-insensitive `omim`) in `apps/`, `data/seed/`, `benchmark/results/public/`.
   - `offline-gate`: fails on any `http(s)://` URL in built `dist/` other than license/attribution links.
   - `no-raw-execute`: ESLint `no-restricted-syntax` bans `db.execute` outside `worker/relateClient.ts`.
   - `cds-language`: fails on `diagnos`, `posterior`, `patient`, `differential` in `apps/web/src/**` except the RUO
     sentence allowlist.
5. Fonts and icons installed locally: `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`,
   `lucide-react`. No CDN links anywhere.
6. `index.html` CSP:
   `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'`.

**Exit gate:** `make bootstrap && make ci` passes on a fresh clone; hashes verify; all four guardrail jobs
are green (and each has a failing-fixture test proving it actually catches a violation).

---

## Phase 1 — M0 verification gate in real Chrome (B leads; A and C pair)

Node already passed most checks (Appendix C). M0 re-runs them **in headless Chrome in a dedicated worker with OPFS**, on
the built static site served by a header-less static server (GitHub Pages cannot set headers). Output:
`docs/m0-receipts.json`, committed.

| ID | Check | Pass criterion | If it fails |
|---|---|---|---|
| M0-1 | `opfs://` name | `pt_${schema}_${mode}_${hash8}` sanitized with `/[^A-Za-z0-9_-]/g → '_'`, ≤ 64 chars, opens | — (measured: dots are rejected) |
| M0-2 | Writable OPFS + ontology preview + seed Mode A in 2 transactions | `:SeedMeta {complete:true}` present after reload; cold total (download + init + seed) **< 8 s** | Seed in one transaction (measured 3.2 s in Node) |
| M0-3 | Warm boot (reopen OPFS writable) | **< 2.5 s** to first ranked query | Drop OPFS; keep seed `.json.gz` in Cache Storage and seed in memory each visit (still offline). Then the persistence claim is removed. |
| M0-4 | Q2 latency, 25 synthetic + 6 preset cases | p95 **≤ 300 ms** typical; **≤ 600 ms** with three broad ruled-out terms | Profile per stage (Appendix C shows how); the known cost centre is the ruled-out step |
| M0-5 | Writable-handle TX: `begin` → `FLIP` → Q2 (`readOnly:true`) → `rollback` | Ranking changes inside TX, identical after; edge counts identical; OPFS store digest unchanged | — (measured in Node) |
| M0-6 | Poisoned TX recovery | After an error or statement timeout inside `begin()`, `rollback()` restores a usable handle | — (measured) |
| M0-7 | Second tab | `locks.request(..., {ifAvailable:true})` returns `null` lock immediately; tab 2 seeds in memory and works | — |
| M0-8 | Full-text | `db.index.fulltext.queryNodes('pheno_text', 'seiz*')` returns `HP:0001250` in top 3; warm p95 < 5 ms | — (Cypher `SEARCH` is vector-only; do not use it) |
| M0-9 | `db.classify(q, paramsJson)` (instance method) | Returns `queryType` `r` for Q2, `w` for `FLIP` | — (`RelateDb.classify` does not exist) |
| M0-10 | Network | Playwright: after first load and `ready`, `context.setOffline(true)`, reload, run all three stops; **0** requests reach the network from page and workers (`response.fromServiceWorker()` hits are allowed and counted separately) | Find and remove the leak |
| M0-13 | Service worker | First visit registers `sw.js` and caches shell, wasm and seed; offline reload loads the page and reaches `ready` from OPFS; a new manifest hash replaces the cache | Without it there is no offline claim: the video then starts online and turns Wi-Fi off **after** load, never reloading |
| M0-11 | Native CLI | `relate import ... --graph-type` (no argument), `relate --preview ontology` + `db.ontology.set` with the YAML **as a string**, `relate serve -d <dir> --read-only --mcp stdio` answers a read | Pin exact working commands in `Makefile` |
| M0-12 | Licences | (a) **HPO uses a custom licence**, not plain CC BY 4.0: `hp.json` points to `https://hpo.jax.org/app/license`. Read it and record whether a subset of terms with rewritten glosses may be redistributed in the public seed, and the required attribution and version wording. (b) Mondo (Mode B and benchmark only) is CC BY 4.0. (c) Orphanet data CC BY 4.0 attribution text. | If HPO terms forbid redistributing a modified copy: ship the seed without rewritten glosses (IDs, labels, synonyms and layperson synonyms exactly as published), with the required attribution and HPO version |

**Exit gate:** `make verify-m0` writes `docs/m0-receipts.json` with every row `PASS` or a documented fallback taken,
and the plan text updated to the fallback. No Phase 3+ code merges before this.

---

## Phase 2 — Data pipeline (A)

Pure Python 3.11 stdlib. One command: `make data && make seed`. Unit tests for every rule below
(`pipeline/tests/`).

**2.1 Inputs and filters**
- HPO: active `HP:` classes only; `IS_A` edges only between active terms. Compute per term: `depth` (shortest hops from
  `HP:0000001`), `n_children`, reflexive ancestor list `anc` (about 11.2 IDs per term on average), `gloss` = first sentence of the
  definition with `OMIM:\d+` removed (subject to M0-12), and `lay` = the HPO **layperson** synonyms (4,899 of the
  19,894 active terms have one, measured). The plain-English label shown first in the UI is `lay[0]` when present,
  else `gloss`, else `label`.
- HPOA: aspect `P` only for scoring. `I` (inheritance) and `C` (onset) are display-only node properties. `H`, `M` dropped.
- **Mode A:** keep `ORPHA:` rows only. **No Mondo mapping (D15):** canonical ID = `ORPHA:*`, display name = the
  Orphanet name in those rows.
- **Mode B (local only):** `ORPHA:` + `OMIM:` rows; `DECIPHER:` excluded (separate terms of use).

**2.2 Frequency rules** (all clamp to `[0.005, 0.995]`)

| Input | Rule |
|---|---|
| `HP:0040280..84` | 0.995, 0.895, 0.545, 0.17, 0.025 |
| `HP:0040285` or qualifier `NOT` | `EXCLUDES_PHENOTYPE` edge, no positive edge |
| `n%` | n/100 |
| `a/b`, `0 ≤ a ≤ b`, `b > 0` | pool **all** ratio rows for the same (disease, term), zeros included: `(Σa + 0.5)/(Σb + 1)` |
| pooled `Σa = 0` | **no edge** (3,072 `0/b` OMIM rows in Mode B; the v2 rule made them +3.9 evidence *for* the disease). 35 Mode B pairs have both `0/b` and `a/b` rows: the zeros go into `Σb`, they are not dropped |
| ratio rows and ordinal/percent rows for the same pair | the pooled ratio wins (it has a denominator) |
| `a > b`, `b = 0`, garbage | reject, log to `data/build/rejects.jsonl` |
| missing | `f_missing` (default 0.5, swept on Dev only), `freq_imputed = true` |
| several ordinal/percent values | median of non-imputed values |

- Same (disease, term) with both a positive and a `NOT` row: **quarantine** — no positive and no exclusion edge, logged
  to `merge_conflicts.jsonl`. Positive term with an explicitly excluded ancestor: keep, log.

**2.3 Disease canonicalization (Mode B only; Mode A uses `ORPHA:*` as is)**
- `skos:exactMatch` to Mondo, from a **tagged** Mondo release. If one Mondo ID absorbs several source IDs whose phenotype profiles have Jaccard < 0.5
  or any positive/`NOT` conflict, keep them as **separate profile nodes** `MONDO:x#ORPHA:y` with a `group_id`; the UI
  groups them under one row and shows the best profile. Report counts both ways.
- Unmapped source IDs keep their own ID; report how many.

**2.4 Information content**
- `|D(h)|` = canonical diseases annotated to `h` or any descendant (propagated through `anc`).
- `ic(h) = -ln(max(|D(h)|, 1) / N_D)` — **unclamped**. `b(h) = clamp(|D(h)|/N_D, 0.005, 0.995)`, used only in the
  ruled-out formula.

**2.5 Genes (D14)**
- Source: `https://purl.obolibrary.org/obo/hp/hpoa/genes_to_disease.txt` (pinned in `sources.lock.json`). It has the
  columns `ncbi_gene_id, gene_symbol, association_type, disease_id, source`, so provenance is explicit.
- Mode A: rows with `disease_id` starting `ORPHA:` **and** `source` = Orphanet `en_product6` only. Edge
  `(:Disease)-[:ASSOCIATED_GENE {assoc_type}]->(:Gene)`; `assoc_type` = the file's value (`UNKNOWN` for all 8,423
  Orphanet rows, measured). Mode B adds `OMIM:` rows (`MENDELIAN`/`POLYGENIC`). Dedupe on `(disease, ncbi_gene_id)`.
  Gene key = `ncbi_gene_id`. Keep only genes linked to a disease in the seed.
- Tier 3 stretch: parse `en_product6.xml` and set `assoc_type = 'disease-causing'` for its disease-causing
  association types. Only those may be called "causal" anywhere.
- Unit test: zero gene edges in Mode A whose source is `mim2gene_medgen` or whose disease is `OMIM:`.
- Rename `CAUSED_BY_GENE` → `ASSOCIATED_GENE` in Query 2, the ontology YAML and the harness; re-measure the gene
  edge count (the 5,283 in Appendix C came from `phenotype_to_genes.txt`).

**2.6 Outputs**
- `data/seed/seed-mode-a.json.gz` (committed after M0-12 clears the HPO licence; attribution header; measured about
  1.65 MB gzipped). Columnar arrays matching `contracts/seed.schema.json`. Written with
  `gzip.compress(data, mtime=0)` and `json.dumps(..., sort_keys=True, separators=(',', ':'))` so the byte-identical
  gate can pass.
- `data/build/seed-mode-b.json.gz` and `data/build/csv/*.csv` with `neo4j-admin` typed headers (gitignored).
- `data/seed/manifest.json`: input hashes, counts, ETL version. The worker's OPFS name uses its hash.

**Measured Mode A counts (harness ETL, re-run 2026-12-09 evening):** 19,894 phenotypes · 24,436 `IS_A` · 4,347
diseases · 115,651 `HAS_PHENOTYPE` · 726 `EXCLUDES_PHENOTYPE` · 3,225 genes · 5,283 gene links. **Caveat:** the
harness mapped Orphanet IDs to Mondo (MONDO IDs and labels) and took genes from `phenotype_to_genes.txt`. With D14 and
D15 the counts will change slightly (raw HPOA header: 4,357 Orphanet diseases). Re-measure after Phase 2 and update
every number in this plan, README and Devpost from the new run.

**Exit gate:** `make test-pipeline` green; `make seed` reproduces `seed-mode-a.json.gz` byte-identically twice;
`license-gate` green on the committed seed.

---

## Phase 3 — Worker, store and engine client (B)

**3.1 `worker/relateClient.ts` — the only file allowed to call Relate**
```ts
export function rows<T>(db: RelateDb, q: string, p: object | null = null, o?: { readOnly?: boolean }): T[] {
  const env = parseEnvelope(db.execute(q, p ? JSON.stringify(p) : null, o)); // params MUST be a JSON string
  if (env.error) throw new RelateError(env.error);                           // errors come back in the envelope
  return env.rows as T[];
}
export function inTx<T>(db: RelateDb, fn: () => T, keep = false): T {
  db.begin();
  try { const r = fn(); if (keep) db.commit(); else db.rollback(); return r; }
  catch (e) { try { db.rollback(); } catch {} throw e; }  // a failed statement poisons the TX until rollback
}
```
Also: WASM trap detection (vendored `trap.js`) → post `{type:'dead'}` once, UI shows "Reload the page".
`setStatementTimeout(5000)` at boot. Every seed float wrapped in `toFloat()` in Cypher (`JSON.stringify(3.0)` is `3`).

**3.2 Boot sequence (`relate.worker.ts`)**
1. `navigator.locks.request('pt-store', {mode:'exclusive', ifAvailable:true}, lock => …)` held for the worker lifetime.
   The callback must **return a promise that never resolves** (e.g. `new Promise(() => {})`) after opening the store;
   if it returns, the lock is released at once. `lock === null` means another tab holds it.
1a. Seed download: GitHub Pages serves `.json.gz` **without** `Content-Encoding`, so decompress in the worker:
   `new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json()`. Verify the manifest hash before seeding.
2. Lock held → `RelateDb.open('opfs://'+slug, false, 'ontology', {maxTraversalDepth: 50})`. No lock → `new RelateDb(false,'ontology',{maxTraversalDepth:50})`, post `{type:'secondaryTab'}`.
3. `MATCH (m:SeedMeta {key:'main'}) RETURN m.data_hash, m.complete`. Matches manifest → ready. Otherwise `db.reset()`, then:
   - TX 1: ontology `set` + `apply`, indexes, full-text index, `Phenotype` + `IS_A` → post `{type:'phase', search:true}`.
   - TX 2: diseases, edges, genes, then `CREATE (:SeedMeta {key:'main', complete:true, data_hash:$h})` → post `{type:'ready'}`.
   - Progress messages per batch (5,000 rows).
4. Garbage-collect other `relate/pt_*` OPFS directories only while holding the lock.

**3.2a Service worker (`apps/web/public/sw.js`, D13)** — about 40 lines, no library.
- `install`: `caches.open('pt-' + MANIFEST_HASH)` and `addAll` the built shell (`index.html`, JS/CSS chunks, fonts),
  `relate_bg.wasm`, `seed-mode-a.json.gz`, `manifest.json`. The list is generated at build time (Vite plugin or a
  post-build script writing `sw-assets.json`).
- `fetch`: same-origin GET → cache first, then network; navigation requests fall back to cached `index.html`.
- `activate`: delete caches whose name is not `pt-` + current hash; `clients.claim()`.
- Register from `main.tsx` after first render. The network counter (§5.1) ignores service-worker hits.

**3.3 RPC contract (`contracts/worker-rpc.ts`)**
`search(q)` · `setCase(caseId, obs[], excl[])` (commits) · `rank(caseId)` · `explain(caseId, diseaseId, witnesses)` ·
`contradictions(caseId)` · `whatIf.begin()` · `whatIf.flip(hpoId, to: 'observed'|'excluded')` ·
`whatIf.annotate(diseaseId, hpoId, freq)` (stretch) · `whatIf.discard()` · `whatIf.keep()` · `classify(q)` ·
`profile(q)` · `ontology()` (returns applied constraints for the drawer).

What-if semantics: `begin` opens a TX on the writable handle and the tab enters what-if mode. All reads run inside it.
Any error → automatic `rollback`, exit what-if, toast. `discard` = `rollback`; `keep` = `commit`. Secondary tabs (in
memory) get the same behaviour; their changes vanish on close.

**Exit gate:** worker unit tests in Node against the vendored WASM (same file, no browser): seed, warm reopen marker,
poisoned TX recovery, flip/rollback digest equality, params-as-string lint, timeout recovery. Browser part covered by
M0-2..M0-7, M0-10 and M0-13 re-run in CI.

---

## Phase 4 — Scoring engine and parity oracle (A writes the oracle, B owns the Cypher)

**4.1** `db/queries/02_rank.cypher` = Appendix A Query 2 (verified). Parameters: `caseId, epsMiss=0.01,
epsExcl=1e-5, gamma=0.9, topK=10, topGenes=5`.

**4.2 Reference scorer** `benchmark/oracle.py` (stdlib) implements §5 directly over the seed JSON. It is the
ground truth for both engines.

**4.3 Parity tests** (`make parity`), Relate WASM vs `oracle.py` (Tier 1; native CLI is Tier 2, Mode B is Tier 2),
for all presets + 200 generated cases + these fixtures:
empty ruled-out list; ruled-out only; multi-parent DAG term; disease-level exclusion hit; a disease that rises from
positive rank 151 to final rank 1 after ruled-out penalties; contradiction input; zero matches; deep (depth ≥ 14)
term; a case whose top 10 contains a tie group. Assert: identical **tie groups** in the top 10 (same set of IDs per
score, compared after rounding scores to 9 decimals; order inside a group is not compared), scores within `1e-9`,
identical witness per (disease, finding), identical pessimistic rank of the target, and
**replay**: `baseline + Σ witness.delta + neg == score` (measured: exact on the sample).

**4.4 Latency budget** (M0-4): p95 ≤ 300 ms Mode A in Chrome. Measured in Node: p50 138–150 ms, p95 206–263 ms;
broad ruled-out stress p95 265–464 ms. Mode B (local): p50 286 ms, p95 625 ms.

**Exit gate:** `make parity` green for WASM and oracle (plus native CLI if Tier 2 is built); latency receipt within
budget.

---

## Phase 5 — Product and UI (C; shell can start after Phase 1, wiring after Phase 4)

**5.1 Layout (responsive, not a fixed 1440 frame)**
- Top bar 56 px: name · `Research use only — not for diagnosis` · data-mode pill (`Orphanet CC-BY · 4,347 diseases`) ·
  `Network since ready: 0` live counter (requests that reached the network from page and worker **after `ready`**,
  via `PerformanceObserver` resource entries in both, excluding service-worker hits; the cold-load download is shown
  separately in the boot panel, never as a failure) · `Proof` · `Cypher` toggle · Tour.
- Left rail 320 px (≥ 1280 px wide), 64 px icon rail (1024–1279), bottom sheet (< 1024).
- Cypher/PROFILE drawer: **closed by default, overlays** the workspace (never steals width).
- Stops: **1 Case · 2 Why · 3 What-If**.

**5.2 Stop 1 — Case**
- Six preset cards (published, phenotype-only vignettes; Phase 6 curates them). Each card: title in plain English,
  "4 findings, 2 ruled out", and the original vs generalist toggle.
- Search with the full-text index over `label`, `synonyms` **and `lay`** (so "long fingers" finds Arachnodactyly);
  each result shows the **plain-English label as the main text** (§2.1), the HPO label second, HPO ID in mono third.
- Chips: present (teal) and ruled out (crimson), each showing the plain-English label inline. Contradiction banner from
  Query 1, with the path, blocking ranking until resolved.
- Results: top 10 diseases (score bar, matched-finding count, associated genes). **Tied diseases share a rank**
  (`=3`) with "tied with N others"; if the tie group crosses position 10, say "and N more with the same score".
  "No strong match" state when the best score is under a calibrated threshold. Top-5 associated-gene strip from the
  global rollup, ties shown the same way.
- Each preset card has **Reset preset** (restores the committed profile after a `Keep (commit)`).

**5.3 Stop 2 — Why (signature view)**
- One swimlane per finding: `finding (gloss)` → `IS_A ×k` chip (up/down) → `matched disease annotation (freq)` →
  `disease` → `gene`. Each lane shows its contribution (`+2.3`) and the sum equals the score shown on Stop 1 (replay).
- Ruled-out lanes show the penalty. Disease-level exclusion lanes are flagged in crimson.
- "Full graph" toggle (Tier 2): `elkjs` layered layout of the union of the witness paths only.

**5.4 Stop 3 — What-If (real transaction)**
- `Start what-if` → banner `Relate transaction open · nothing saved yet` with the live `db.classify` badge.
- Click a chip to flip present ↔ ruled out (writes the graph inside the TX). Rank deltas use pessimistic ranks, so a
  reshuffle inside a tie group is never shown as a move. Rank table animates deltas
  (transform/opacity only, < 240 ms, respects reduced motion; `aria-live="polite"`).
- Drawer shows the actual Cypher run (`FLIP`, then Query 2 with only `$caseId`).
- `Discard (rollback)` restores; a check shows edge counts and ranking identical to before. `Keep (commit)` saves.

**5.5 Boot and empty states**
- Before `phase.search`: full skeleton + determinate bar "Loading 19,894 phenotype terms and 4,347 diseases in this
  browser — no server".
- Search usable after Phase 1 commit; presets, ranking and tour **disabled until `ready`** (pill: "Ranking unlocks in
  a few seconds").
- Secondary tab banner; WASM-dead banner; statement-timeout toast.

**5.6 Tour** (starts only after `ready`): 1) load generalist preset, 2) open its top result in Why, 3) what-if flip and
discard, 4) open the Cypher drawer + network counter.

**Exit gate:** Playwright `e2e/` green at 1440×900 and 1280×800 (1024×768 and axe-core are Tier 2): cold boot gate,
offline reload (M0-13), all presets, tour, what-if flip/discard digest check, keyboard path (Tab/Enter/Escape),
0 console errors.

---

## Phase 6 — Benchmark and presets (A)

**6.1 Pre-registration** (`benchmark/PREREGISTRATION.md`, committed and tagged before any test-split run): source
manifest hashes, case manifest, split rules, eligibility, transformations, systems, tuning grid, metrics, primary
contrast, tie rules, what counts as failure.

**6.2 Cohort**
- Pinned `phenopacket-store` release. Eligible: ≥ 2 present `P` terms, gold disease mappable to a canonical node.
  Freeze the case manifest **before** mode filtering; publish counts and exclusions with reasons.
- Gold genes from each phenopacket's `interpretations[].diagnosis.genomicInterpretations` (never from the graph).
- **Splits by paper (and known shared families):** Dev 30% / Test 70% by paper, over the whole eligible cohort.
- **Mode A (hosted, headline): no citation-based leakage control exists (D12).** All 116,471 Orphanet `P` rows cite
  `ORPHA:`, never a PMID (measured), so masking is a no-op. Report Mode A results as "retrieval against Orphanet expert
  profiles on published case reports; we cannot rule out that curators used the same papers". As a descriptive
  breakdown only, report Mode A metrics separately for papers cited / not cited anywhere in HPOA.
- **Mode B (local, Tier 2): the leakage analysis lives here.**
  - **Direct-citation-disjoint:** paper PMID not cited anywhere in HPOA. Report the real count; do not move the split
    if it is under 150 papers.
  - **Cited pool:** evaluated with masking (6.3) and unmasked, to report sensitivity. If the graph-vs-baseline gap is
    much larger on cited papers than on uncited ones, say that leakage is driving it.
  - Disclose that 60.9% of HPOA `P` rows cite no PMID, so citation disjointness cannot rule out indirect curation.
- **Temporal track:** Tier 3.
- The 76.9% PMID-overlap figure came from a 78-case sample; quote only the full-cohort number from `cohort.py`.

**6.3 Masking (Mode B only)** — in the ETL, on **source rows before merging**: drop rows whose exact PMID token set intersects the
case's PMIDs, then rebuild frequencies, conflicts, IC, and baseline profiles. Never substring matching.

**6.4 Regimes**
- A — as curated. B — **synthetic coarsening**: `floor(n/2)` eligible terms (depth > 2 parent exists) each replaced by
  one parent, chosen by `sha256(seed|case|term)` order; publish the transformed inputs and how many terms were lost to
  pruning.

**6.5 Systems** (same masked KB, same disease universe, same dev-only tuning budget)

| ID | System | Role |
|---|---|---|
| B1 | Exact-term overlap (SQL) | ablation: no ontology |
| B2 | DuckDB port of §5 | **Tier 3.** `oracle.py` already is the parity oracle; a DuckDB port adds a third copy of the math. Build only if everything else is done |
| B3 | BM25 over phenotype-label profiles (stdlib or `rank_bm25`), optional TF-IDF/SVD hybrid | text retrieval baseline, CPU-deterministic, no model download |
| B4 | Resnik best-match average with **unclamped** IC, all common ancestors, symmetric BMA | classic semantic similarity |
| — | Published LIRICAL (Java, local, same files) | Tier 3 |
| Ours | Relate WASM (Tier 1) and Relate native (Tier 2) | both reported if built; must agree |

**6.6 Metrics and statistics**
- **Rank = pessimistic rank** (1 + number of other diseases with score ≥ the gold disease's score, D11), for every
  system. Also report the optimistic rank so readers see how much ties matter. Pre-register this.
- Disease R@1/5/10, MRR@10; associated-gene R@1/5 where a gold gene exists; coverage-conditional and end-to-end
  (unrankable gold = miss).
- Report the fraction of Mode A cases whose gold maps to an Orphanet disease, and note that Orphanet often groups
  several OMIM subtypes into one disorder, so Mode A and Mode B numbers are not comparable.
- Paper-clustered bootstrap 95% CIs for the one primary contrast (PhenoTrace vs B4, Regime B, Mode A Test, R@1) and
  for secondaries. Paired paper-level sign-flip permutation test with Holm correction: Tier 2. No McNemar.
- Per-case CSV: Mode A version public; Mode B version private (contains OMIM IDs).
- Engineering table (separate): seed time, store bytes, memory, rank p50/p95, rank+witness, flip+rerank+rollback —
  Relate WASM vs DuckDB-WASM on the same machine, if built; otherwise only Relate with the measured numbers.

**6.7 Presets:** six cases from the Dev split (never Test), gold disease present in Mode A with Orphanet annotations,
target in top 3 in Mode A **by pessimistic rank and not tied with any other disease**, at least two with ruled-out
findings that move the pessimistic rank. The README says the presets were chosen from Dev for the demo. Stored as phenotype-only JSON
(`{preset_id, title, observed, excluded, target_id, target_gene, citation}`), no demographics, no OMIM strings.

**Exit gate:** `make benchmark MODE=A` (judge-reproducible) generates `benchmark/results/public/*.md` (and
`MODE=B` locally if Tier 2 is built); WASM vs `oracle.py` parity = 100%; the frozen Test run happens once, after the
pre-registration tag.

---

## Phase 7 — `./judge.sh` (Tier 1) and native surfaces (Tier 2) (B)

1. (Tier 2) `make build-native`: `relate import -d data/build/native --nodes Phenotype=... --relationships IS_A=... --graph-type`
   (target must not exist), then ontology `set` (YAML passed as a JSON string) + `apply`; print constraints created and
   `skipped` **as maps**.
2. (Tier 2) `native/demo_cli.sh` (appendix demo, optional): `relate serve -d data/build/native --read-only --mcp stdio` with a
   Claude Desktop config in `native/mcp/README.md` and one recorded transcript.
3. **`./judge.sh`** (< 15 s, no network after clone, no keys):
   1) verify Relate hashes (signature too if Tier 3 is built); 2) seed Mode A in Node from the committed seed;
   3) ontology apply count; 4) the six presets' expected target pessimistic rank and top-3 tie groups (committed
   fixtures); 5) replay check on one case; 6) what-if flip → rollback
   digest equality; 7) `benchmark/results/public/summary.json` recomputed from committed per-case CSV. Prints PASS/FAIL
   per line. `./judge.sh --web` adds the Playwright offline run.

**Exit gate:** `./judge.sh` passes on a fresh clone with Wi-Fi off in under 15 s on a 2021 laptop.

---

## Phase 8 — Hardening (all)

- Run the cold path 3 times in CI (wiped OPFS; 20 times is Tier 3): no empty ranking ever shown before `ready`.
- Kill the tab during seed (Playwright `page.close()` mid-TX 2): next load rebuilds cleanly.
- Two tabs, then close the writer: the other tab keeps working (memory copy).
- Offline reload on the **deployed** GitHub Pages URL (not only localhost): page loads, reaches `ready`, counter 0.
- Safari and Firefox smoke tests: Tier 3. README states "tested in Chrome".
- Licence audit: `THIRD_PARTY_LICENSES.md` with the HPO licence text and attribution wording from M0-12, Orphanet
  CC BY 4.0 attribution **and a summary of the changes made** (frequency midpoints, filtering, glosses if kept),
  Mondo CC BY 4.0 (Mode B and benchmark), phenopacket-store BSD-3 full text.
- Language audit: no "patient/diagnosis/probability" outside the RUO sentence; no "causal gene" unless D14's stretch
  is built; preset wording "published case profile".
- Error taxonomy from Dev failures written into the README limitations section.

**Exit gate:** all CI jobs green three runs in a row; manual 5-minute judge script (§9.3) passes for two people who did
not build the UI.

---

## Phase 9 — Docs, video and submission (C leads, all review)

**9.1 README first screen:** one-line value · RUO line · 10 s GIF (real WASM, Mode A, warm) · "Verify in 15 s:
`./judge.sh`" · hosted link · a small proof table with **Mode A** measured numbers (pessimistic rank, CIs,
denominators) and the D12 sentence directly under it, then (if Tier 2 is built) a Mode B section clearly labeled
"local, includes OMIM, run `make reproduce`", which is where the citation/masking analysis appears.

**9.2 Video (1:50, real app, Mode A):**
0:00 Wi-Fi off, reload the app (warm: service worker + OPFS), pick the generalist preset · 0:15 Stop 2 swimlanes: a
vague finding matched through `IS_A` to a specific disease feature and its associated gene, sum = score · 0:45 Stop 3:
start TX, flip a finding to ruled out, pessimistic rank moves, Discard → identical · 1:15 Cypher drawer: the case is
read from the graph, `classify` badge, ontology constraints · 1:35 terminal: `./judge.sh` PASS, "Network since ready: 0"
· close on the RUO line. If M0-13 fails: start online, turn Wi-Fi off after `ready`, never reload on camera.

**9.3 The 5-minute judge script (used in Phase 8 testing)**
1. Open URL cold, see progress, ranking unlocks. 2. Click preset 1, read the top result in plain English.
3. Open Why, check one lane's contribution. 4. What-if flip + discard. 5. Open Cypher drawer. 6. Search "seizure",
add it, see the ranking change. Every step must work without explanation.

**Exit gate:** a fresh person follows the README on a clean machine and gets PASS from `./judge.sh` and the hosted demo
loading offline on second visit.

---

## 5. Scoring specification (the formula Query 2 implements)

Inputs from the graph: present findings `O`, ruled-out findings `E` of case `c`.

1. **Antichains.** `O_min` drops any present term that is an ancestor of another present term. `E_min` drops any
   ruled-out term that is a descendant of another ruled-out term.
2. **Contradiction.** If any `e ∈ E` is an ancestor-or-self of any `o ∈ O`, return the shortest path and do not rank.
3. **Baseline.** `C = Σ_{o∈O_min} (ln ε_miss + ic(o))`, `ε_miss = 0.01`. (Constant per case; makes scores comparable to
   the written likelihood ratio and keeps the miss term exact.)
4. **Best match per (disease d, finding o)**, value `q`:
   - exact: disease annotated to `o` → `q = f(d,o)`;
   - disease annotated to an ancestor `a` of `o` at `h ≥ 1` hops, `depth(a) ≥ 2` → `q = f(d,a)·γ^(h-1)/n_children(a)`;
   - disease annotated to a descendant `t` of `o` within 3 hops, `depth(o) ≥ 2` → `q = f(d,t)·γ^h` (patient wrote the
     vague term; the disease has the specific one);
   - disease explicitly excludes `o` or any ancestor of `o` → `q = ε_excl = 1e-5` (overrides all positive matches);
   - positive `q` floored at `ε_miss`. Contribution `δ(d,o) = ln(q/ε_miss)`; ties broken by exclusion first, then
     larger `q`, fewer hops, smaller HPO ID.
5. **Ruled-out penalty** for each `e ∈ E_min`: `F = max f(d,t)` over disease annotations `t` that are `e` or below `e`;
   `pen = min(0, ln(1-F) - ln(1-b(e)))`; zero if none. Computed once per ruled-out term, **before** any truncation.
6. **Score** `S(d) = C + Σ_o δ(d,o) + Σ_e pen(d,e)`; only diseases with at least one witness are ranked. Output is
   ordered by score, then ID **for display stability only**; the reported **rank is the pessimistic rank** (D11), and
   tie groups are returned so the UI can show `=k`. Ties are common because Orphanet frequencies come in 5 bands
   (measured: 2 distinct scores in the hallmark case's top 10). Optional, Tier 2, pre-registered and chosen on Dev
   only: a secondary key that breaks ties by the share of the disease's very frequent / obligate features that the
   case explains.
7. **Gene score** = max `S(d)` over diseases linked to the gene by `ASSOCIATED_GENE`, computed over all ranked
   diseases, with the supporting disease returned; ties shown as ties.
8. **Shown to users:** `S(d)` as "score", and `exp(S-S_max)` normalised over the displayed list as "relative weight".
   Named "LIRICAL-inspired ontology likelihood score". Tunables (`γ ∈ {0.8,0.9,1.0}`, `f_missing ∈ {0.3,0.5,0.7}`,
   `ε_excl ∈ {1e-3,1e-5}`) are chosen on Dev only.

Known approximations (state them in the README): the ancestor branching rule is a one-level LIRICAL approximation
extended with hop decay; the descendant match is capped at 3 hops; annotations are treated as independent.
`ic(o)` sits in the per-case baseline, so it changes the absolute score but **not the ranking**; do not describe the
method as "IC-weighted ranking".

---

## 10. Repository layout

```text
phenotrace/
├── judge.sh                    # 15 s offline verification
├── Makefile                    # bootstrap data seed build-native parity benchmark verify-m0 e2e reproduce ci
├── README.md  THIRD_PARTY_LICENSES.md
├── vendor/                     # Relate SHA256SUMS(.sig), allowed_signers, assets.json
├── contracts/                  # seed.schema.json, worker-rpc.ts (frozen after Phase 1)
├── db/
│   ├── phenotrace.ontology.yaml # Ontology Graph Spec 1.2.0 (Appendix B)
│   └── queries/                # 01_contradictions 02_rank 03_explain 04_set_case 05_flip .cypher
├── pipeline/                   # fetch_data.py sources.lock.json parse_hpo.py parse_hpoa.py canonicalize.py
│   │                           # genes.py export_seed.py export_csv.py tests/
├── benchmark/                  # PREREGISTRATION.md oracle.py cohort.py splits.py mask.py baselines/ stats.py
│   └── results/public/         # Mode A outputs only
├── apps/web/
│   ├── vendor/relate-wasm/     # verified copy of the 1.6.0 package
│   ├── src/worker/             # relateClient.ts relate.worker.ts seed.ts whatif.ts
│   ├── src/features/           # case/ why/ whatif/ proof/ tour/ cypher-drawer/
│   └── e2e/                    # boot.spec offline.spec presets.spec whatif.spec a11y.spec
├── native/                     # build_native.sh demo_cli.sh mcp/README.md
└── docs/                       # m0-receipts.json architecture.md limitations.md
```

---

## 11. Risk register (top silent killers and their guardrails)

| Risk | Guardrail (already in a phase gate) |
|---|---|
| Params passed as an object → WASM trap kills the worker | `relateClient.ts` only; lint ban; trap banner (P3) |
| Error inside TX ignored → every later query fails | `inTx` always rolls back; test (P3) |
| Ranking shown before diseases load | `ready` gate + 20 cold-boot CI runs (P5, P8) |
| OMIM sneaks into hosted assets | filter before mapping; `license-gate` CI (P0, P2) |
| CDN font or icon breaks "0 network" | local packages; CSP; offline Playwright (P0, M0-10) |
| Custom DAG eats a month | swimlanes first; `elkjs` only (P5) |
| Benchmark looks rigged or leaky | `oracle.py` parity; pre-registration tag; D12 sentence on Mode A; masking in Mode B only (P6) |
| Ties turned into fake ranks | pessimistic rank in metrics, `=k` in UI, untied presets (D11; P4, P5, P6) |
| Offline reload fails on camera | service worker + M0-13 on the deployed URL (D13; P8) |
| "Causal gene" overclaim | `ASSOCIATED_GENE` + language gate (D14; P8) |
| HPO licence forbids the modified seed | M0-12 before committing the seed; fallback = unmodified fields only |
| Scope overruns the deadline | §S tiers; Tier 2 starts only if Tier 1 is green by Fri 12:00 IST |
| Upstream files change under us | `sources.lock.json` hashes; fetch refuses mismatch (P0) |
| Score shown doesn't match explanation | replay check in parity tests and `judge.sh` (P4, P7) |

---

## Appendix A — Verified Cypher (Relate 1.6.0 WASM, measured)

Seed statements wrap every float in `toFloat()`. Indexes come from the ontology keys; add the full-text index:
`CREATE FULLTEXT INDEX pheno_text IF NOT EXISTS FOR (p:Phenotype) ON EACH [p.label, p.synonyms, p.lay]` (`lay` = pipe-joined layperson synonyms; re-check M0-8 with "long fingers").

**Case writes (three statements, committed outside what-if):**
```cypher
MERGE (c:Case {case_id: $caseId}) WITH c OPTIONAL MATCH (c)-[r:OBSERVED|EXCLUDED]->() DELETE r;
MATCH (c:Case {case_id: $caseId}) UNWIND $obs  AS h MATCH (p:Phenotype {hpo_id: h}) CREATE (c)-[:OBSERVED]->(p);
MATCH (c:Case {case_id: $caseId}) UNWIND $excl AS h MATCH (p:Phenotype {hpo_id: h}) CREATE (c)-[:EXCLUDED]->(p);
```

**Query 1 — contradictions:**
```cypher
MATCH (c:Case {case_id: $caseId})-[:OBSERVED]->(o:Phenotype), (c)-[:EXCLUDED]->(e:Phenotype)
WHERE e.hpo_id IN o.anc
MATCH p = (o)-[:IS_A*0..16]->(e)
WITH o, e, p ORDER BY length(p) ASC
WITH o, e, head(collect(p)) AS p
RETURN o.hpo_id AS observed_id, e.hpo_id AS excluded_id, [n IN nodes(p) | n.hpo_id] AS path
```

**Query 2 — ranking (reads only the case graph):**
```cypher
MATCH (c:Case {case_id: $caseId})
OPTIONAL MATCH (c)-[:EXCLUDED]->(e:Phenotype)
WHERE NOT EXISTS { MATCH (c)-[:EXCLUDED]->(e2:Phenotype) WHERE e2 <> e AND e2.hpo_id IN e.anc }
WITH c, collect(e) AS excl
OPTIONAL MATCH (c)-[:OBSERVED]->(o:Phenotype)
WHERE NOT EXISTS { MATCH (c)-[:OBSERVED]->(o2:Phenotype) WHERE o2 <> o AND o.hpo_id IN o2.anc }
WITH excl, collect(o) AS obs
WITH excl, obs, reduce(s = 0.0, x IN obs | s + log($epsMiss) + x.ic) AS baseline
CALL (obs, excl) {
  UNWIND obs AS o
  CALL (o) {
    MATCH p = (o)-[:IS_A*0..16]->(t:Phenotype) WHERE t.depth >= 2
    WITH t, min(length(p)) AS hops
    MATCH (d:Disease)-[r:HAS_PHENOTYPE]->(t)
    RETURN d, t, hops, 'up' AS dir,
           CASE WHEN hops = 0 THEN r.freq ELSE r.freq * ($gamma ^ (hops - 1)) / t.n_children END AS q, false AS excl_hit
    UNION
    MATCH p = (o)<-[:IS_A*1..3]-(t:Phenotype) WHERE o.depth >= 2
    WITH t, min(length(p)) AS hops
    MATCH (d:Disease)-[r:HAS_PHENOTYPE]->(t)
    RETURN d, t, hops, 'down' AS dir, r.freq * ($gamma ^ hops) AS q, false AS excl_hit
    UNION
    UNWIND o.anc AS aid
    MATCH (t:Phenotype {hpo_id: aid})<-[:EXCLUDES_PHENOTYPE]-(d:Disease)
    RETURN d, t, 0 AS hops, 'disease_excludes' AS dir, $epsExcl AS q, true AS excl_hit
  }
  WITH o, d, t, hops, dir, excl_hit, CASE WHEN excl_hit THEN q WHEN q < $epsMiss THEN $epsMiss ELSE q END AS q
  ORDER BY excl_hit DESC, q DESC, hops ASC, t.hpo_id ASC
  WITH o, d, head(collect({obs: o.hpo_id, obs_label: o.label, matched: t.hpo_id, matched_label: t.label,
                           hops: hops, dir: dir, q: q, delta: log(q / $epsMiss)})) AS w
  RETURN d, w.delta AS pos, 0.0 AS neg, w
  UNION ALL
  UNWIND excl AS e
  MATCH (ch:Phenotype) WHERE e.hpo_id IN ch.anc
  MATCH (ch)<-[r:HAS_PHENOTYPE]-(d:Disease)
  WITH e, d, max(r.freq) AS F
  WITH e, d, log(1.0 - F) - log(1.0 - e.b) AS l WHERE l < 0.0
  RETURN d, 0.0 AS pos, l AS neg, null AS w
}
WITH baseline, d, sum(pos) AS pos_delta, sum(neg) AS neg, collect(w) AS witnesses
WHERE size(witnesses) > 0
WITH d, witnesses, baseline + pos_delta + neg AS score, neg
ORDER BY score DESC, d.canonical_id ASC
WITH collect({id: d.canonical_id, name: d.name, score: score, neg: neg, witnesses: witnesses, node: d}) AS ranked
CALL (ranked) {
  UNWIND ranked AS x
  WITH x, x.node AS dn
  MATCH (dn)-[:ASSOCIATED_GENE]->(g:Gene)
  WITH g, x ORDER BY x.score DESC, x.id ASC
  WITH g, head(collect(x)) AS top
  ORDER BY top.score DESC, g.symbol ASC
  LIMIT $topGenes
  RETURN collect({symbol: g.symbol, score: top.score, via: top.id}) AS genes
}
RETURN size(ranked) AS candidates,
       [x IN ranked[0..$topK] | x {.id, .name, .score, .neg, .witnesses}] AS diseases,
       genes
```

**Query 3 — witness paths for one disease (both ends bound; 4 ms Mode A):**
```cypher
MATCH (d:Disease {canonical_id: $diseaseId})
UNWIND $witnesses AS w
MATCH (o:Phenotype {hpo_id: w.obs}), (t:Phenotype {hpo_id: w.matched})
CALL (o, t, w) {
  WITH o, t, w WHERE w.obs = w.matched
  RETURN [o.hpo_id] AS path
  UNION
  WITH o, t, w WHERE w.obs <> w.matched AND w.dir IN ['up', 'disease_excludes']
  MATCH p = (o)-[:IS_A*1..16]->(t)
  WITH p ORDER BY length(p) ASC LIMIT 1
  RETURN [n IN nodes(p) | n.hpo_id] AS path
  UNION
  WITH o, t, w WHERE w.dir = 'down'
  MATCH p = (o)<-[:IS_A*1..3]-(t)
  WITH p ORDER BY length(p) ASC LIMIT 1
  RETURN [n IN nodes(p) | n.hpo_id] AS path
}
OPTIONAL MATCH (d)-[r:HAS_PHENOTYPE]->(t)
RETURN w.obs AS obs, w.matched AS matched, w.dir AS dir, r.freq AS freq, path
```

**What-if flip (inside `begin()`; then re-run Query 2 with the same `$caseId`):**
```cypher
MATCH (c:Case {case_id: $caseId})-[r:OBSERVED]->(p:Phenotype {hpo_id: $hpoId})
DELETE r
CREATE (c)-[:EXCLUDED]->(p)
```

**Search:** `CALL db.index.fulltext.queryNodes('pheno_text', $q) YIELD node, score RETURN node.hpo_id, node.label, node.gloss LIMIT 10`

---

## Appendix B — `db/phenotrace.ontology.yaml` (applied in WASM: 41 constraints, 12 skipped)

The working copy is `~/phenotrace_v3_verify/phenotrace.ontology.yaml`. Keys: `Phenotype.hpo_id`,
`Disease.canonical_id`, `Gene.ncbi_gene_id`, `Case.case_id`. Typed: `ic`, `b` FLOAT; `depth`, `n_children` INTEGER;
`HAS_PHENOTYPE.freq` FLOAT, `freq_imputed` BOOLEAN; `ASSOCIATED_GENE.assoc_type` STRING (renamed from
`CAUSED_BY_GENE`, D14; add `Phenotype.lay` STRING). Endpoints for all six relationship types. The 12 skipped entries
are descriptive parts (aliases) that the engine stores but does not enforce; show them in the drawer as stored, not
enforced. `pattern` on `hpo_id` is descriptive too — validate IDs in the ETL and the worker.

---

## Appendix C — Measured receipts (2026-12-09, Node 26, in-memory, `@relate/relate-wasm@1.6.0`)

| Measurement | Mode A | Mode B (local) |
|---|---|---|
| Nodes/edges | 4,347 diseases · 115,651 HAS_PHENOTYPE · 726 EXCLUDES · 5,283 gene links | 10,693 diseases · 245,376 · 720 · 11,032 |
| `0/n` rows dropped | 0 | 3,072 |
| ETL | 0.8 s | not recorded |
| Seed (one TX, 5,000-row batches, ontology applied) | **3.2 s** | 9.0 s |
| Query 2 p50 / p95 (25 synthetic cases) | **138–150 / 206–263 ms** | 286 / 625 ms |
| Query 2 with three broad ruled-out terms | p50 186–303, p95 265–464 ms | not measured |
| v2 Query 2 for comparison (council member 1) | p50 1,307 / p95 2,559 ms (Mode B graph) | — |
| Target disease at rank 1 (synthetic, sanity only) | 23–24 / 25 | 20 / 25 |
| Hallmark generalist case (seizure, ID, GDD, hypotonia) | ranks 2,185 candidates (v2: 0 rows) | returns candidates |
| Replay `baseline + Σδ + neg = score` | exact | exact |
| Query 3 | 4 ms | 16 ms |
| What-if flip → top-3 changes → rollback restores ranking and edge counts | yes | yes (top-3 unchanged in that case) |
| Error inside TX → rollback → handle usable | yes | — |
| Full-text `seiz*` | `HP:0001250` first | — |
| OPFS name with dots | rejected | — |
| **Re-run (review, 2026-12-09 evening)**: seed / Q2 p50 / p95 / Q3 | 3,158 ms / 142 / 210 ms / 3.8 ms; replay exact; rollback restores counts | — |
| **Score ties** (`/tmp/pt_review/ties.mjs`), hallmark case | 2 distinct scores in top 10; tie group at rank 10 = 9; largest tie group = 194 | — |
| **Score ties**, vague 3-term case (`HP:0000707, HP:0000924, HP:0000478`) | 5 distinct scores in top 10; largest tie group = 426 | — |
| Orphanet `P` rows citing a PMID | **0 of 116,471** (all cite `ORPHA:`) | — |
| Orphanet rows in `genes_to_disease.txt` | 8,423, all `association_type = UNKNOWN` | OMIM: 7,094 `MENDELIAN`, 582 `POLYGENIC` |
| HPO terms with a layperson synonym | 4,899 of 19,894 | — |
| Pairs with both `0/b` and `a/b` rows | — | 35 |

Timings varied ±30% between runs on a loaded laptop; M0 re-measures in Chrome. The 23–24/25 "rank 1" sanity figure
used ID tie-breaking and is not valid under D11; re-measure with pessimistic rank.

## Appendix D — Still unverified (owned by M0 or Phase 6)

- Chrome OPFS writable warm/cold times and writable-handle transactions (M0-2/3/5).
- GitHub Pages delivery, service worker and offline second visit (M0-10, M0-13).
- `phenopacket-store` figures quoted in v2: 76.9% PMID overlap (78-case sample), 88.8% with ruled-out terms, the
  74.8%/53.3% spike (unmasked, OMIM space, ID tie-break), and whether ≥ 150 direct-citation-disjoint test papers exist
  (Phase 6 cohort step). None of these may appear in README, video or Devpost until re-measured.
- HPO licence terms for redistributing a modified subset (M0-12).
- Mode A counts after D14/D15 (Orphanet canonical IDs, `genes_to_disease.txt`).
- Whether Orphanet `en_product6.xml` disease-causing types can be parsed in time (D14 stretch, Tier 3).
- Devpost rules on one person appearing on more than one submission (TailChain and PhenoTrace).
- Native `--read-only=live` and Aura push: out of scope for v3.

## Appendix E — v2 → v3 change log

| v2 | v3 |
|---|---|
| `ic > 2.5` gate | removed; IC used only as information (§5) |
| positive LLR divided by the matched term's background | divided by the patient term's (`ic(o)` in baseline) |
| constant miss penalty | exact baseline + sparse deltas |
| `EXCLUDES_PHENOTYPE` unused | overrides the finding's match |
| `LIMIT 150` before ruled-out penalties | penalties computed once per ruled-out term over all diseases |
| ruled-out denominator `1-b(c)`, could be positive | `1-b(e)`, capped at 0 |
| unordered witness | witness is the argmax; replay test |
| genes after top-10 cut | global gene rollup |
| top-K softmax "probability" | score + relative weight |
| `shortestPath` Query 3 (runtime error) | bound-endpoint paths |
| `RelateDb.classify`, object params, `SEARCH` | `db.classify`, JSON-string params, `db.index.fulltext.queryNodes` |
| `--graph-type <file>` | `--graph-type` flag + typed CSV headers |
| ontology native-only stub | 1.2.0 YAML applied in WASM and native |
| TX writes `:Case` that ranking never reads | ranking reads `:Case`; flip inside TX; rollback verified |
| Mode B numbers on a Mode A demo | Mode A leads everywhere |
| `0/1` → 0.25 frequency | `0/n` → no edge |
| genes joined after Mondo merge (OMIM leak) | genes filtered to the mode before mapping |
| PMID `CONTAINS` mask on merged edges | exact-token mask on source rows before merging, then rebuild |
| "leakage-free unseen PMID" | "direct-citation-disjoint" + temporal track |
| McNemar | paper-level permutation test |
| dense RAG with model download | BM25 (+ optional TF-IDF/SVD) |
| four stops, drawer always open, custom DAG | three stops, overlay drawer, swimlanes |
| dropzone, Aura push, WAL demo | cut |

## Appendix F — v3 → v3.1 change log (review fixes)

| v3 | v3.1 |
|---|---|
| rank = position after `ORDER BY score, id` | pessimistic rank; `=k` tie display; untied presets; tie-group parity (D11) |
| Mode A "direct-citation-disjoint" split as leakage control | Mode A has none (0 PMIDs in Orphanet rows), stated under the table; leakage analysis in Mode B (D1 <!-- [illegible in source photo] -->
| offline reload with no service worker | `sw.js` + M0-13; counter = "network since ready" (D13) |
| `CAUSED_BY_GENE` from `phenotype_to_genes.txt` | `ASSOCIATED_GENE {assoc_type}` from `genes_to_disease.txt` filtered by `source` (D14) |
| Mode A canonical MONDO IDs (harness) vs Orphanet names (spec) | Mode A uses `ORPHA:*` and Orphanet names; Mondo in Mode B only (D15) |
| "HPO licence" assumed open | custom HPO licence checked in M0-12 before committing the seed |
| search over label + exact synonyms | plus layperson synonyms; plain-English label = layperson synonym first |
| `0/b` rows dropped before pooling | zeros pooled into `Σb`; edge dropped only if `Σa = 0` |
| non-deterministic gzip | `mtime=0`, sorted keys |
| lock callback unspecified | callback returns a never-resolving promise |
| `.json.gz` fetch unspecified | `DecompressionStream('gzip')` in the worker |
| no "Reset preset" after Keep | Reset preset on each card |
| no dated plan | §S schedule, Tier 1/2/3, freeze Fri 19:30 IST, submit Fri 23:30 IST |
| signature check, DuckDB B2, Safari/Firefox, 20× cold boot, Java LIRICAL, temporal track | Tier 3 |
| native CLI parity/MCP, `elkjs`, Mode B benchmark, permutation test, axe + 1024 | Tier 2 |

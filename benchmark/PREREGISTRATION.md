<!-- Type: Reference -->
# PhenoTrace benchmark pre-registration (prereg-v1)

- **Status:** Frozen at git tag `prereg-v1`. `benchmark/run.py --split test` refuses to run if this file differs
  from the tag.
- **Created:** 2026-12-09
- **Scope:** Mode A (Orphanet, hosted demo) only. Mode B (Tier 2) is not built.

This file was written after the Dev split had been run and used for tuning. The Test split has not been run.
It runs exactly once, after this file is tagged.

## Sources

| File | SHA-256 | Release |
|---|---|---|
| `hp.json` | `a7b3a012e7b4007a35a7cf8da35f2373b54cc16907f80d13d62470d31f833501` | HPO v2026-09-01 |
| `phenotype.hpoa` | `e89aa39c8f97bf5a52c5d160f9250a603681d630ade8ec2679d84ac5aece1f72` | HPO v2026-09-01 (2026-09-02) |
| `genes_to_disease.txt` | `7937a1b92779dc8614e39ace623b443c7c71dd15e4de11d5e52b14e331ab5978` | HPO v2026-09-01 |
| `mondo.sssom.tsv` | `317ac4bf93be1deff4406b4d7d18bb730ead3c4f5c7c814f75d24be7f6ef302f` | Mondo v2026-09-01 |
| `all_phenopackets.zip` | `d0c70005bb09b87035087516252b6b539fbc0415be7c664b73c9cde7eedf205a` | phenopacket-store 0.1.27 |

Mode A seed: `seed-mode-a.json.gz`, SHA-256 `29525945b4e0ac0b5d8a7291015b6969aa7f463cf99bc1e2829869dbc761d075`
(ETL 3.1.0, byte-identical across runs). URLs are in `pipeline/sources.lock.json`.

## Case manifest and eligibility

The frozen case manifest is `benchmark/manifest/cases.csv`, SHA-256
`f9f8e910afba37e268f8725cb9c4e44f9f0c4bcf26a7e82ba068bce3415305ce`. It lists every packet, before mode filtering,
with its split and its exclusion reason. `benchmark/cohort.py` builds it. Counts are in
`benchmark/results/public/cohort.json`.

1. General eligibility: at least 2 present (`excluded` false) HPO terms found in the HPO release, and exactly one
   gold disease.
2. Mode A eligibility: the gold disease maps OMIM → Mondo → Orphanet through `skos:exactMatch` rows to exactly one
   `ORPHA:` ID, and that disease is in the Mode A seed.
3. Ruled-out terms are kept if they are in the HPO release and are not an ancestor-or-self of a present term.
   Present terms not in the release are dropped (17 terms across the cohort).
4. Gold genes are the `geneContext.symbol` values in each packet's `genomicInterpretations`, never taken from the
   graph.

Measured: 10,377 packets, 9,854 generally eligible, 3,481 Mode A eligible (Dev 754 / Test 2,727 cases; 145 / 353
papers).

## Split

The split is by paper (the packet's PMID): a paper goes to Dev if `int(sha256("phenotrace-split-v1|" + PMID)[:8],
16) % 100 < 30`, otherwise to Test. Every case from one paper is in the same split. Known shared families are not
detected beyond this.

## Regimes

- **A:** the curated phenotypes.
- **B:** synthetic coarsening. With n present terms, take `floor(n/2)` eligible terms (terms with a parent at depth
  greater than 2), ordered by `sha256("phenotrace-regime-b-v1|case|term")`. Replace each with its smallest-ID parent
  at depth greater than 2. Then drop duplicates and terms that became an ancestor of another present term, and drop
  ruled-out terms that became an ancestor of a present term. The report gives the totals.

## Systems

All systems use the same Mode A graph and the same disease universe.

| ID | System | Tuned on Dev |
|---|---|---|
| Ours | Plan §5 score (Query 2) over Relate WASM 1.6.0, the code the browser ships | γ over {0.8, 0.9, 1.0} × ε_excl over {1e-3, 1e-5}; f_missing is a no-op in Mode A (0 imputed frequencies). Chosen: γ = 0.8, ε_excl = 1e-5, ε_miss = 0.01 |
| B1 | Exact-term overlap: the count of present terms annotated exactly | none |
| B3 | Okapi BM25 over the labels of each disease's annotated terms; the query is the present terms' labels | k1 over {0.9, 1.2, 1.5, 2.0} × b over {0.5, 0.75, 1.0}. Chosen: k1 = 0.9, b = 0.5 |
| B4 | Symmetric best-match-average Resnik, MICA over all common ancestors, unclamped IC from the seed | none |

Selection rule: the highest number of Dev cases at pessimistic rank 1, summed over both regimes. Ties keep the plan
default. B1, B3 and B4 do not use ruled-out findings.

## Metrics and tie rules

- Rank = **pessimistic rank** (D11): 1 + the number of other diseases with a score of at least the gold's, after
  rounding scores to 9 decimals. The optimistic rank (1 + the number with a strictly higher score) is also reported.
- A gold disease the system does not rank is a miss, counted end to end. Coverage is reported separately.
- Disease R@1, R@5, R@10 and MRR@10.
- Gene R@1 and R@5 over cases with a gold gene. Gene score = the maximum disease score over the diseases linked to
  the gene, with the same pessimistic rank. A gold gene with no Orphanet link is a miss.
- A descriptive breakdown by whether the case's paper is cited anywhere in `phenotype.hpoa`. This is not a leakage
  control in Mode A (D12).

## Primary contrast

The primary contrast is R@1(Ours) − R@1(B4) in Regime B, Mode A, on the Test split. The report gives a
paper-clustered bootstrap 95% CI (2,000 resamples, seed 20261209). Secondary contrasts are Ours vs B1, B3 and B4 in
Regime A, and Ours vs B1 and B3 in Regime B, each with the same bootstrap. No multiplicity correction is applied to
the secondary contrasts; they are descriptive.

## What counts as failure

- **Improvement claimed:** only if the primary CI lower bound is above 0.
- **No evidence of improvement:** the CI includes 0. The report says so in those words.
- **Worse:** the CI upper bound is below 0. The README and the video say so.
- Every number is reported as measured, whatever its direction. No system, metric or split is dropped after the
  Test run.
- An engine failure on a case counts as a miss. The run must also show WASM-vs-oracle parity of 100% on the parity
  suite (`make parity`).

## Known limits stated in advance

- Mode A cannot control citation leakage (D12): "Mode A is retrieval against Orphanet expert profiles on published
  case reports; we cannot rule out that curators used the same papers."
- Orphanet groups several OMIM subtypes into one disorder, and only 35.3% of generally eligible cases map. Mode A
  numbers are not comparable to OMIM-level benchmarks.
- The presets were chosen from Dev for the demo and are not evidence.

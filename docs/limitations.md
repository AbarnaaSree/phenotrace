<!-- Type: Explanation -->
# Limitations

- **Status:** Live
- **Last reviewed:** 2026-12-10

## The pre-registered result is negative

On the frozen Test split (Mode A, Regime B), PhenoTrace's R@1 is 8.7 points below Resnik best-match average (B4),
with a 95% CI of −14.6 to −1.8. It is also below BM25 (B3). The pre-registered rule calls this "worse than B4", and
this repository reports it that way.

## Why it loses: an exploratory error taxonomy (Dev only)

This analysis ran on the Dev split only, after the Test run, and does not change the result above
([the error taxonomy data](../benchmark/results/public/dev_error_taxonomy.json)).

| Dev, Regime A (754 cases) | Share |
|---|---|
| Ruled-out penalties pushed the gold disease down | 45.0% |
| Hit at rank 1 | 25.6% |
| Other | 17.4% |
| Outranked by a disease with a much larger profile | 11.1% |
| No exact term match (only ancestor or descendant matches) | 0.9% |

The ruled-out penalty (plan §5.5) is the main failure. Published case reports list many ruled-out findings: 697 of
754 Dev cases have some, with a median of 9. Orphanet bands put "very frequent" near 0.9, so a single ruled-out
finding that the gold disease usually shows costs about ln(0.1) ≈ −2.3. Many of these findings are age-dependent or
incompletely penetrant in real reports.

With every ruled-out finding removed, Dev R@1 rises from 25.6% to 40.5% in Regime A, and from 22.4% to 37.5% in
Regime B. That is above B3 and B4 on Dev, which do not use ruled-out findings at all. A softened or capped penalty is
the obvious next step. Claiming it would need a new pre-registration and a new held-out split; it cannot be claimed
from this Test run.

## Data and scope

- **Mode A only.** Orphanet groups several OMIM subtypes into one disorder, and only 35.3% of eligible case reports
  map to a single Orphanet disease. These numbers are not comparable to OMIM-level benchmarks.
- **Leakage (D12).** Orphanet annotations cite no PubMed IDs, so this analysis cannot rule out that curators used the
  same papers. The breakdown by whether a paper is cited in HPOA is descriptive only.
- **Genes are associations.** Orphanet links carry `assoc_type`, which is `UNKNOWN` in this release. The app never
  calls a gene causal.
- **HPO licence (M0-12).** The seed keeps HPO content unaltered and the app shows the required acknowledgement, but
  publishing the seed waits on the owner's sign-off, so it is built locally and not yet published.

## Method approximations

- The ancestor match is a one-level LIRICAL approximation, extended with hop decay.
- The descendant match stops at 3 hops.
- Annotations are treated as independent.
- Ties are common because Orphanet frequencies come in 5 bands. The app shows them as `=k` and ranks them
  pessimistically.

## Engineering

- Tested in Chrome only (desktop 1440 and 1280 px).
- Search requests sent during the first-boot seeding wait until the seed transaction finishes, because the seed runs
  synchronously in the worker.
- The plan's "depth ≥ 14" parity fixture does not exist in this release: the deepest term by shortest `IS_A` path is
  at depth 13, so the fixture uses the deepest term.

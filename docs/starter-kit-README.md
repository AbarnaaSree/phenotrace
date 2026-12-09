# PhenoTrace: plan and starter kit

Everything the team needs to build PhenoTrace for the Relate by Neo4j hackathon.
Deadline: Fri 11 Dec 2026 18:00 PST = **Sat 12 Dec 07:30 IST**. Code freeze Fri 19:30 IST, submit Fri 23:30 IST.

## Read in this order

| File | What it is |
|---|---|
| `docs/plan.md` | **Build plan v3.1, the source of truth.** Decisions D1-D15, schedule and tiers (§S), phases 0-9 with exit gates, scoring (§5), verified Cypher (Appendix A), measured numbers (Appendix C), open items (Appendix D). |
| `docs/agent-prompts.md` | Prompts for the coding agents: shared brief, A (data & science), B (engine), C (UI), lead, release checker, PR reviewer, status block. |
| `docs/post-build.md` | Rules and checklist after Tier 1 is green: README, video, Devpost, go/no-go. |
| `spike/` | The verification harness behind the plan's measured numbers. |
| `vendor/relate-wasm/` | `@relate/relate-wasm` 1.6.0, copied from TailChain's vendored copy; hashes in `vendor/SHA256SUMS`. |
| `archive/master-spec-v2-superseded.md` | The v2 spec. **Superseded:** several API facts and formulas in it are wrong (see plan Appendix E). Do not build from it. |

## Run the spike (Node 22+)

```sh
cd spike
./fetch_spike_data.sh          # ~140 MB into /tmp/phenotrace_v3_verify/data/ (override with PT_DATA)
node verify.mjs A              # seed, ontology, Query 1/2/3, what-if rollback, latency
node ties.mjs                  # score-tie measurement behind decision D11
```

The spike is a reference, not the product. It differs from the plan in three ways the team must not copy: Mondo IDs in
Mode A (plan D15), genes from `phenotype_to_genes.txt` with `CAUSED_BY_GENE` (D14), and `0/b` rows dropped before
pooling (§2.2).

## Kick-off

1. Create the team repo; copy this folder in (`docs/`, `spike/`, `vendor/`, `.gitignore`).
2. Each engineer starts one agent: paste `docs/agent-prompts.md` Section 0, then their role prompt.
3. Open before Thursday: the HPO licence check (plan M0-12, blocks committing the seed) and the Devpost rule on one
   person appearing on two entries.

Research Use Only. Not a medical device; not for diagnosis.

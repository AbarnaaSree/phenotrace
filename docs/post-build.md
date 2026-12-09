# PhenoTrace — After the Build: Submission Rules and Checklist (aligned with build plan v3.1)

> **Source of truth:** `phenotrace_build_plan_v3.md` (v3.1). If this guide and the plan disagree, the plan wins.
> **Audience:** the 3-person team, once Tier 1 of the plan (§S) is green.
> **Deadline:** Fri 11 Dec 2026, 18:00 PST = **Sat 12 Dec, 07:30 IST** (checked on `relate.devpost.com`).
> **Code freeze:** Fri 11 Dec, 19:30 IST. **Submit:** Fri 11 Dec, 23:30 IST.

---

## 1. Who judges and what they look for

### 1.1 Rubric (100 points)
| Criterion | Points | What earns it for PhenoTrace | What loses it |
|---|---|---|---|
| Relate & connected context | 30 | The ranking walks `IS_A` in Cypher and reads the case **from the graph**;
 a real `db.begin()`/`db.rollback()` changes what Cypher traverses; Ontology Graph Spec 1.2.0 applied **in the browser**;
  `db.classify` shown live | Claiming features that don't run; Relate used as a lookup table |
| Functionality | 25 | One static URL; boots, ranks and reloads offline (service worker + OPFS);
0 console errors; presets work at once | Blank spinner, ranking shown before `ready`, offline reload failing on camera |
| Usefulness | 20 | Rare-disease phenotype matching on real HPO and Orphanet data; plain-English labels;
 honest RUO wording | "Diagnoses patients", "causal genes", invented accuracy |
| Docs & reproducibility | 15 | `./judge.sh` PASS in < 15 s offline; pre-registration tag; per-case results;
 limitations | Numbers nobody can rerun |
| Creativity | 10 | Witness swimlanes (finding → `IS_A` hops → disease → gene, sum = score);
 the live transaction flip | Generic chatbox or dashboard |

### 1.2 The judges (from the competitive research)
- **Five `relatedb/relate` committers** (Michael Hunger, Oskar Hane, William Lyon, Andreas Kollegger, Yaru Lin) will
  read the code. Every API name must match 1.6.0 exactly: `db.classify(q, paramsJson)` (instance method),
  JSON-string params, `db.index.fulltext.queryNodes`, `begin/commit/rollback`, `new RelateDb(false, 'ontology', …)`.
  Oskar Hane co-authored the Ontology Graph Spec, so show the applied constraints in the Cypher drawer (41 created,
  12 stored-but-not-enforced aliases, labeled as such).
- **Jennifer Reif** will check the benchmark: pre-registration, fair baselines (B1 exact overlap, B3 BM25, B4 Resnik),
  pessimistic rank for ties, paper-clustered CIs, and the honest Mode A sentence (rule 6).
- **Stephen Chin** wants receipts: `./judge.sh`, `docs/m0-receipts.json`, the offline Playwright run.
- **Kate Smith** checks the 10-second read: plain-English labels first, one clear path per finding.

---

## 2. The rules

1. **Receipts over claims.** Every number in README, UI, video and Devpost comes from a committed output file, linked
   next to the number. The v2-era figures (76.9% PMID overlap, 88.8%, 74.8% vs 53.3%, 1.71 MB, 10,753 diseases) may
   **not** appear anywhere unless re-measured by the v3.1 pipeline.
2. **No backend.** Static site on GitHub Pages. Nothing to sleep, crash or rate-limit.
3. **Offline means offline reload.** The service worker (D13) must serve the shell, wasm and seed. Test it on the
   **deployed** URL, not only localhost. If M0-13 failed, never reload on camera and say "works offline after first
   load", not "offline".
4. **Ties are ties.** Ranks shown and reported are pessimistic ranks (D11). Never show "#1" for a disease tied with
   others; never call a reshuffle inside a tie group a "rank move".
5. **Genes are "associated genes"** (D14). "Causal gene" only for links marked disease-causing from Orphanet
   `en_product6`, if that stretch was built.
6. **The Mode A sentence goes directly under every Mode A results table:** "Retrieval against Orphanet expert
   profiles on published case reports. Orphanet annotations cite no PubMed IDs, so we cannot rule out that curators
   used the same papers." Leakage analysis (masking, cited vs uncited papers) is shown only for Mode B, and only if
   Tier 2 was built.
7. **Licences:** zero OMIM strings in the repo, git history, seed or hosted bundle (`license-gate` green;
   `git log --all --stat | grep -i hpoa` empty). `THIRD_PARTY_LICENSES.md` has the HPO licence text and attribution
   from M0-12, Orphanet CC BY 4.0 with a summary of changes, Mondo CC BY 4.0 (if used), phenopacket-store BSD-3.
   Root `LICENSE` (MIT or Apache-2.0).
8. **Research Use Only wording.** RUO line in the top bar, README first screen, Devpost and video end card. Banned:
   "diagnose/diagnostic", "patient", "probability/posterior", "clinical decision support", "outperforms clinicians",
   "causal gene" (see rule 5), "IC-weighted ranking" (IC does not change the order). Allowed: "published case
   profile", "ranks rare diseases against an ontology knowledge graph", "retrieval on published case reports".
9. **No strategy talk in public files:** no rubric scores, no competitor names, no judge names, no "built to win".
10. **Say what is not there.** README states: tested in Chrome only (if Safari/Firefox were cut), Mode B is local, the
    presets were chosen from the Dev split for the demo, and the known approximations from plan §5.
11. **Freeze at Fri 19:30 IST.** After the freeze: typo and broken-link fixes only, with CI re-run after each commit.

---

## 3. Checklist after Tier 1 is green

### Phase A — Receipts (Fri until 19:30 IST)
- [ ] `make verify-m0` → `docs/m0-receipts.json`, every row PASS or a documented fallback, plan text updated.
- [ ] `make test-pipeline` and `make parity` green (WASM vs `oracle.py`, tie groups, replay check).
- [ ] `benchmark/PREREGISTRATION.md` tagged **before** the single frozen Test run; the tag date is visible in git.
- [ ] `make benchmark MODE=A` → `benchmark/results/public/summary.md`, `per_case.csv`, limitations / error taxonomy.
- [ ] Playwright offline run on the deployed URL: offline reload reaches `ready`, "Network since ready: 0".
- [ ] `./judge.sh` passes on a fresh clone with Wi-Fi off in < 15 s.
- [ ] Re-measured Mode A counts (diseases, edges, genes) copied into README and Devpost from the Phase 2 manifest.
- [ ] Secret and path scan: no `.env`, keys, or `/Users/...` paths.

### Phase B — Hosted demo and screenshots
- [ ] Deploy `apps/web/dist` to GitHub Pages.
- [ ] New Chrome Incognito window at 1440×900 and 1280×800: 0 console errors, 0 404s, no clipped text.
- [ ] Stop 1 loads a preset at once; tied diseases show `=k`; plain-English labels first.
- [ ] Stop 2 swimlanes: each lane's contribution adds up to the score on Stop 1.
- [ ] Stop 3: start what-if, flip a finding, pessimistic rank moves, Discard restores ranking and edge counts.
- [ ] Second tab shows the "temporary copy" banner and still works.
- [ ] Tour runs start to finish.
- [ ] Screenshots, full width, after data loads, labeled "real app, Mode A":
  1. `01-why-swimlanes.png` (cover image: Stop 2 with the Cypher drawer open)
  2. `02-case-ranking.png` (Stop 1)
  3. `03-whatif-rollback.png` (Stop 3 with the transaction banner)
  4. `04-proof.png` (Proof modal: Mode A table + the rule 6 sentence)
  5. `05-offline.png` (DevTools offline + "Network since ready: 0")

### Phase C — README first screen
1. One-line description and the RUO line.
2. 10 s GIF (real WASM, Mode A, warm), with alt text.
3. "Verify in 15 s: `./judge.sh`" and the hosted link.
4. Proof table from `summary.md`: system, R@1/R@5/MRR with 95% CIs (pessimistic rank), denominators, the rule 6
   sentence under it, and the reproduce command.
5. Relate 1.6 feature table, each row linking to the exact file: case-in-graph ranking (`db/queries/02_rank.cypher`),
   transaction what-if (`apps/web/src/worker/whatif.ts`), ontology in WASM (`db/phenotrace.ontology.yaml`),
   `db.classify` badge, full-text search, OPFS + Web Lock (`relate.worker.ts`), service worker (`public/sw.js`).
   Native CLI / MCP only if Tier 2 was built, in a separate "local" row.
6. Limitations: approximations, ties, Mode A leakage sentence, Chrome-only if applicable, presets from Dev.
7. Licences and RUO.

### Phase D — Video (1:45–1:55, real app, Mode A, no slides, no intro)
Follow plan §9.2:
- **0:00** Wi-Fi off, reload (warm), pick the generalist preset.
- **0:15** Stop 2 swimlanes: a vague finding matched through `IS_A` to a specific disease feature and its associated
  gene; lane contributions add up to the score.
- **0:45** Stop 3: start the transaction, flip a finding to ruled out, the rank moves, Discard puts it back exactly.
- **1:15** Cypher drawer: the case is read from the graph, `db.classify` badge, applied ontology constraints.
- **1:35** Terminal: `./judge.sh` PASS; "Network since ready: 0". End card: name, repo URL, live URL, RUO line.
- Captions (SRT) uploaded. Video Public or Unlisted, tested in Incognito.
- If M0-13 failed: start online, switch Wi-Fi off after `ready`, do not reload.

### Phase E — Devpost form
- **Tagline (≤ 60 chars):** `Rare-disease phenotype graph that runs offline on Relate 1.6`
- **Cover:** `01-why-swimlanes.png`.
- **What it does:** three bullets (ontology ranking with visible paths; transaction what-if with rollback; runs in
  the browser, offline after first load).
- **How Relate is used:** the README feature table with links.
- **Benchmark:** the Mode A table with the rule 6 sentence and the pre-registration link.
- **Challenges:** no `.rl` loading in 1.6 WASM → two-transaction seed into OPFS with a `:SeedMeta` marker and a Web
  Lock; ties from banded frequencies → pessimistic ranks; Orphanet-only hosted data to keep OMIM out.
- **Links:** live URL, repo, `benchmark/results/public/summary.md`.
- Add every teammate to the submission. Check the Devpost rules on one person appearing on two entries (TailChain and
  PhenoTrace) before submitting.

---

## 4. Go / no-go before clicking Submit (someone who did not write the code checks each box)

- [ ] Repo public; `LICENSE` + `THIRD_PARTY_LICENSES.md` present; no OMIM, HPOA files or secrets in history.
- [ ] Live URL in Incognito: loads, ranks, offline reload works (or the wording follows rule 3), 0 console errors.
- [ ] Fresh clone: `./judge.sh` PASS offline.
- [ ] Every number in README, Devpost and video matches the committed output files.
- [ ] No banned word from rule 8; no "#1" on a tied disease; genes called "associated".
- [ ] Rule 6 sentence under every Mode A table.
- [ ] Video plays in Incognito, under 2:00, captions on.
- [ ] All teammates added; multiple-entry rule checked.

## 5. Timeline (IST)

| When | What |
|---|---|
| Fri 11 Dec, 19:30 | Code freeze |
| Fri 19:30–23:30 | Numbers check, fresh-clone `judge.sh`, video, GIF, screenshots, Devpost form |
| **Fri 11 Dec, 23:30** | **Submit** (Devpost allows edits until the cutoff) |
| Sat 12 Dec, 06:30 | Incognito check of live URL, repo and video; fix only broken links or typos |
| **Sat 12 Dec, 07:30** | Devpost closes |


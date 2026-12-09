<!-- Type: Reference -->
# Agent transcript: Claude Code working a case through the PhenoTrace MCP server

- **Status:** Recorded 2026-12-10 (Claude Code headless, Sonnet, PhenoTrace MCP tools only)
- **Last reviewed:** 2026-12-10

**Research use only — not for diagnosis.** The case is the published case behind the app's featured preset
(PMID:22541558). The agent saw only the words below, not the HPO IDs or the paper's reported disease.

## Reproduce

```bash
claude -p "$(cat docs/agent/prompt.txt)" --mcp-config .mcp.json --strict-mcp-config \
  --allowedTools "mcp__phenotrace__*" --model sonnet
```

Model output varies between runs; the tool results are deterministic for the same arguments.

## Prompt

> Research use only, not for diagnosis. A published case report describes: small lower jaw, hearing loss, abnormally shaped ears, downslanting eyes, abnormal thumbs. Ruled out: cleft palate, absent lower eyelashes. Using only the phenotrace tools: map the words to HPO terms, rank the diseases, explain the top two scores through their IS_A paths, find the finding that best separates the leaders, and test it with what_if in both directions. End with a short plain-English summary of what the graph shows.

## Tool calls

| # | Tool | Arguments (abridged) | Result (abridged) |
|---|---|---|---|
| 1 | `search_phenotypes` | `{"text": "small lower jaw"}` | top hit HP:0000347 Micrognathia |
| 2 | `search_phenotypes` | `{"text": "hearing loss"}` | top hit HP:0000365 Hearing impairment |
| 3 | `search_phenotypes` | `{"text": "abnormally shaped ears"}` | top hit HP:0000377 Abnormal pinna morphology |
| 4 | `search_phenotypes` | `{"text": "downslanting eyes"}` | top hit HP:0025337 Red eye |
| 5 | `search_phenotypes` | `{"text": "abnormal thumbs"}` | top hit HP:0001172 Abnormal thumb morphology |
| 6 | `search_phenotypes` | `{"text": "cleft palate"}` | top hit HP:0000175 Cleft palate |
| 7 | `search_phenotypes` | `{"text": "absent lower eyelashes"}` | top hit HP:0007646 Absent lower eyelashes |
| 8 | `search_phenotypes` | `{"text": "downslanted palpebral fissures"}` | top hit HP:0000494 Downslanted palpebral fissures |
| 9 | `search_phenotypes` | `{"text": "downslanting"}` | top hit HP:0000494 Downslanted palpebral fissures |
| 10 | `rank_diseases` | `{"observed": ["HP:0000347", "HP:0000365", "HP:0000377", "HP:0000494", "HP:0001172"], "excl…` | 1753 candidates; 1. Wolf-Hirschhorn syndrome 8.703; 2. Nager syndrome 8.598; =4. Rubinstein-Taybi syndrome due to CREBBP mutations 7.683 |
| 11 | `explain_score` | `{"disease_id": "ORPHA:280", "observed": ["HP:0000347", "HP:0000365", "HP:0000377", "HP:000…` | score 8.70, replay_ok True; Little lower jaw (Micrognathia)→Little lower jaw (Micrognathia) (0 hops, +4.49); Downward slanting of the opening between the eyelids (Downslanted palpebral fissures)→Downward slanting of the opening between the … |
| 12 | `explain_score` | `{"disease_id": "ORPHA:245", "observed": ["HP:0000347", "HP:0000365", "HP:0000377", "HP:000…` | score 8.60, replay_ok True; Little lower jaw (Micrognathia)→Little lower jaw (Micrognathia) (0 hops, +4.49); Deafness (Hearing impairment)→Deafness (Hearing impairment) (0 hops, +4.49); Downward slanting of the opening between the eyelids (… |
| 13 | `findings_to_check` | `{"observed": ["HP:0000347", "HP:0000365", "HP:0000377", "HP:0000494", "HP:0001172"], "excl…` | Hypospadias (favours Wolf-Hirschhorn syndrome); Abnormal mouth (Abnormality of the mouth) (favours Wolf-Hirschhorn syndrome); Abnormal lip (Abnormal lip morphology) (favours Wolf-Hirschhorn syndrome) |
| 14 | `what_if` | `{"observed": ["HP:0000347", "HP:0000365", "HP:0000377", "HP:0000494", "HP:0001172", "HP:00…` | after: 1. Nager syndrome (was 9); 2. Rubinstein-Taybi syndrome due to CREBBP mutations (was >10); 3. Otopalatodigital syndrome type 2 (was >10); rolled back, identical True, hash 254babe7 = 254babe7 |
| 15 | `what_if` | `{"observed": ["HP:0000347", "HP:0000365", "HP:0000377", "HP:0000494", "HP:0001172"], "excl…` | after: 1. Wolf-Hirschhorn syndrome (was 5); 2. Rubinstein-Taybi syndrome due to EP300 haploinsufficiency (was 8); 3. Rubinstein-Taybi syndrome (was 4); rolled back, identical True, hash 9ec0cf1f = 9ec0cf1f |

## Agent's answer

Research use only, not for diagnosis. All numbers below are ranking scores, not likelihoods.

## 1. Words to HPO terms

| Case wording | HPO term |
|---|---|
| Small lower jaw | HP:0000347 Micrognathia |
| Hearing loss | HP:0000365 Hearing impairment |
| Abnormally shaped ears | HP:0000377 Abnormal pinna morphology |
| Downslanting eyes | HP:0000494 Downslanted palpebral fissures |
| Abnormal thumbs | HP:0001172 Abnormal thumb morphology |
| Ruled out: cleft palate | HP:0000175 |
| Ruled out: absent lower eyelashes | HP:0007646 |

"Downslanting eyes" returned nothing useful until I searched "downslanted palpebral fissures". The first plain-language searches for the other terms mapped directly.

## 2. Ranking (1,753 candidates)

| Rank | Disease | Score |
|---|---|---|
| 1 | Wolf-Hirschhorn syndrome (ORPHA:280) | 8.703 |
| 2 | Nager syndrome (ORPHA:245) | 8.598 |
| =4 | Rubinstein-Taybi syndrome, CREBBP form and EP300 form | 7.683 |
| 5 | Rubinstein-Taybi syndrome (unspecified) | 7.410 |
| 6 | Otopalatodigital syndrome type 2 | 7.355 |

The top two are only 0.1 apart, so this is not a clear win.

## 3. Why the top two scored as they did

Both replay checks passed, so the parts add up to the score.

**Wolf-Hirschhorn**
- Micrognathia and downslanted fissures matched exactly (4.49 each).
- Hearing impairment matched exactly but at a lower annotated frequency (0.545), so it contributed 4.00.
- Ears matched in 2 hops: abnormal pinna → abnormal location of ears → posteriorly rotated ears (4.05).
- Thumb matched in 1 hop: abnormal thumb → preaxial polydactyly (3.78).
- The cleft palate exclusion cost only −0.10.

**Nager**
- Micrognathia, hearing impairment and downslanted fissures all matched exactly at 0.895 (4.49 each).
- Thumb matched in 1 hop: abnormal thumb → aplasia/hypoplasia of the thumb (4.27).
- Ears matched in 2 hops: abnormal pinna → aplasia/hypoplasia of external ear → microtia (3.55).
- The cleft palate exclusion cost −0.70, which is the main reason Nager sits just behind.

## 4. Finding that best separates them

`findings_to_check` returned only findings that favour Wolf-Hirschhorn (frequency 0.895 vs 0 for Nager). These included hypospadias, small head, wide-set eyes and epicanthus. Nothing favoured Nager. I tested **microcephaly (HP:0000252)**, which is easy to check in a case report.

## 5. What-if in both directions

Each test ran in a transaction that was rolled back, and the ranking hashes matched afterwards.

| Microcephaly | Wolf-Hirschhorn | Nager |
|---|---|---|
| Present | #1, 10.443 | #9 (was #1) |
| Ruled out | #5, 6.620 | #1, 8.598 |

The finding flips the order of the two leaders in both directions. If microcephaly is present, Wolf-Hirschhorn leads and Nager falls to 9th. If it is ruled out, Nager leads and Wolf-Hirschhorn falls to 5th. In the "ruled out" case, Rubinstein-Taybi (CREBBP) and otopalatodigital syndrome type 2 also move ahead of Wolf-Hirschhorn.

## Plain-English summary

The five findings fit both Wolf-Hirschhorn and Nager syndrome almost equally well. Nager is slightly penalised for the ruled-out cleft palate, which is common in that condition. The case report doesn't say whether the head is small, and that one unknown decides the order of the top two. Microcephaly is annotated in Wolf-Hirschhorn but not in Nager. Rubinstein-Taybi syndrome is the other family that stays close to the top.

The ranking reflects how well the stated findings overlap each disease's annotated profile, and it says nothing about the likelihood of any condition.

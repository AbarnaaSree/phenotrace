<!-- Type: Reference -->
# Third-party licences and attribution

- **Status:** Live. The HPO entry is pending the M0-12 licence review.
- **Last reviewed:** 2026-12-10

The project code is under the MIT licence (`LICENSE`). Data and bundled software keep their own licences, listed
below. No OMIM data is in this repository, its history, the seed or the built site (`license-gate` enforces this).

## Human Phenotype Ontology (HPO), release v2026-09-01

- **Licence:** the HPO custom licence at https://hpo.jax.org/app/license (the `dc:terms/license` value in `hp.json`).
  This is not plain CC BY 4.0.
- **Rights holders, as stated in `hp.json`:** Peter Robinson, Sebastian Koehler, The Human Phenotype Ontology
  Consortium, and The Monarch Initiative.
- **Status: PENDING (M0-12).** Nobody has yet confirmed that the licence allows redistributing the derived seed, which
  holds rewritten glosses (`OMIM:` references removed). Until it is confirmed, the seed is not committed and is not
  deployed. `make data seed` builds it locally from the pinned release. If redistribution of a modified copy is not
  allowed, the fallback is the plan's: ship IDs, labels, synonyms and layperson synonyms exactly as published, with
  the required attribution and version.
- **Used for:** the phenotype terms, their `IS_A` hierarchy, layperson synonyms and glosses. `phenotype.hpoa` and
  `genes_to_disease.txt` are read only at build time and are never committed.

## Orphanet data (via HPO annotations), CC BY 4.0

- **Licence:** Creative Commons Attribution 4.0 International, https://creativecommons.org/licenses/by/4.0/
- **Attribution:** Orphanet, INSERM. Phenotype annotations and gene–disease associations for rare diseases, as
  distributed in the HPO annotation release v2026-09-01 (`phenotype.hpoa`, `genes_to_disease.txt` rows from
  `en_product6`). https://www.orpha.net
- **Changes made:**
  - Kept: aspect `P` rows with an `ORPHA:` disease ID.
  - Frequency bands mapped to the midpoints in `pipeline/common.py`; ratios pooled per disease and term.
  - Frequencies clamped to [0.005, 0.995].
  - Excluded-frequency rows turned into `EXCLUDES_PHENOTYPE` edges.
  - Conflicts resolved by the documented rules (`pipeline/parse_hpoa.py`).
  - Gene links kept as published, with `assoc_type`, and shown as "associated" genes, never as causal.
  - Disease names are the Orphanet names.

## Mondo, release v2026-09-01, CC BY 4.0

- **Licence:** Creative Commons Attribution 4.0 International, https://creativecommons.org/licenses/by/4.0/
- **Attribution:** Mondo Disease Ontology, Monarch Initiative. https://github.com/monarch-initiative/mondo
- **Used for:** the benchmark only. `mondo.sssom.tsv` `skos:exactMatch` rows map each case's gold disease to an
  Orphanet ID. Mondo is not in the seed or the app.

## phenopacket-store, release 0.1.27, BSD 3-Clause

- **Used for:** the benchmark cases. The case manifest commits only phenopacket IDs, PMIDs, splits and Orphanet
  gold IDs, never the packets themselves.

```text
BSD 3-Clause License

Copyright (c) 2022, Monarch Initiative

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Relate 1.6.0 WASM (`@relate/relate-wasm`), Apache-2.0

The vendored package in `vendor/relate-wasm` is verified by `vendor/SHA256SUMS` and keeps its own `package.json`
licence field: Apache-2.0.

## Web dependencies

| Package | Licence |
|---|---|
| react, react-dom | MIT |
| lucide-react | ISC |
| @fontsource-variable/inter | OFL-1.1 |
| @fontsource-variable/jetbrains-mono | OFL-1.1 |

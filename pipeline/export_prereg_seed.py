"""Rebuild the pre-registered benchmark seed (ETL 3.1.0 layout) for the frozen benchmark only.

Usage: python3 -I pipeline/export_prereg_seed.py
Writes data/build/seed-mode-a.prereg.json.gz, byte-identical to the seed pinned in benchmark/PREREGISTRATION.md, and
refuses to write anything else. That layout carries shortened glosses and precomputed derived fields, so it is a local
build artefact only: never committed, never deployed. The app ships pipeline/export_seed.py's seed, which keeps HPO
content unaltered and derives the same values on load. benchmark/run.py reads this file, so `make reproduce` and the
Dev runs score exactly the inputs that were pre-registered.
"""
from __future__ import annotations

import hashlib
import os
import sys
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import BUILD, RAW  # noqa: E402
from export_seed import build, encode  # noqa: E402
from ic import compute_ic  # noqa: E402
from parse_hpo import load_hpo  # noqa: E402
from parse_hpoa import read_rows  # noqa: E402

PREREG_SEED = BUILD / "seed-mode-a.prereg.json.gz"
PREREG_SHA256 = "29525945b4e0ac0b5d8a7291015b6969aa7f463cf99bc1e2829869dbc761d075"
PREREG_ATTRIBUTION = (
    "Contains data from the Human Phenotype Ontology (HPO, release {hpo}; https://hpo.jax.org) and "
    "HPO annotations (phenotype.hpoa version {hpoa}), used under the HPO licence. Disease-phenotype "
    "annotations and gene associations in this file come from Orphanet (https://www.orpha.net), CC BY 4.0. "
    "Changes: subset to active terms and Orphanet rows; frequencies mapped to numeric midpoints and clamped; "
    "glosses are the first definition sentence; derived fields ic, b, depth, n_children and anc added. "
    "Research use only; not for diagnosis."
)


def build_prereg() -> dict:
    seed, _ = build("A")
    terms, _, hpo_version = load_hpo(RAW / "hp.json")
    _, hpoa_version = read_rows(RAW / "phenotype.hpoa")
    hp = seed["has_phenotype"]
    ic = compute_ic(terms, list(zip(hp["disease"], hp["hpo_id"], hp["freq"], hp["freq_imputed"])),
                    len(seed["diseases"]["canonical_id"]))
    ids = seed["phenotypes"]["hpo_id"]
    hpo_release = hpo_version.rstrip("/").split("/")[-2] if "/" in hpo_version else hpo_version
    ph = seed["phenotypes"]
    return {
        **seed,
        "attribution": PREREG_ATTRIBUTION.format(hpo=hpo_release, hpoa=hpoa_version),
        "phenotypes": {
            "hpo_id": ids,
            "label": ph["label"],
            "synonyms": ph["synonyms"],
            "lay": ph["lay"],
            "gloss": [terms[h].gloss for h in ids],
            "ic": [ic[h][0] for h in ids],
            "b": [ic[h][1] for h in ids],
            "depth": [terms[h].depth for h in ids],
            "n_children": [terms[h].n_children for h in ids],
            "anc": [terms[h].anc for h in ids],
        },
    }


def main() -> int:
    blob = bytearray(encode(build_prereg()))
    blob[9] = 19  # pinned file was built on macOS (zlib OS byte 19); CI checks a Linux rebuild matches
    blob = bytes(blob)
    got = hashlib.sha256(blob).hexdigest()
    if got != PREREG_SHA256:
        print(f"export_prereg_seed: sha256 {got[:12]} differs from the pre-registered {PREREG_SHA256[:12]} "
              f"(Python {sys.version.split()[0]}, zlib {zlib.ZLIB_RUNTIME_VERSION}; a different zlib can change the "
              f"compressed bytes even when the content is identical)", file=sys.stderr)
        return 1
    PREREG_SEED.parent.mkdir(parents=True, exist_ok=True)
    PREREG_SEED.write_bytes(blob)
    print(f"export_prereg_seed: {PREREG_SEED.name} sha256 {got[:12]}, the pre-registered seed")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Build the columnar seed and its manifest (plan §2.6).

Usage: python3 -I pipeline/export_seed.py [--mode A] [--out data/build]
Writes <out>/seed-mode-a.json.gz (matches contracts/seed.schema.json) and <out>/manifest.json,
plus data/build/merge_conflicts.jsonl and data/build/rejects.jsonl. Byte-identical across runs:
gzip mtime=0, json sort_keys, compact separators. HPO content is verbatim (see ATTRIBUTION); the app and
benchmark/oracle.py derive ic, b, depth, n_children and anc when they load it.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import pathlib
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import BUILD, ETL_VERSION, F_MISSING_DEFAULT, RAW, ROOT, load_lock, write_jsonl  # noqa: E402
from genes import build_genes, read_gene_rows  # noqa: E402
from parse_hpo import load_hpo  # noqa: E402
from parse_hpoa import build_annotations, read_rows  # noqa: E402

ATTRIBUTION = (
    "This service/product is using the Human Phenotype Ontology (release {hpo}; "
    "https://human-phenotype-ontology.github.io), with HPO annotations (phenotype.hpoa version {hpoa}). Cite: "
    "Koehler S, et al. The Human Phenotype Ontology project. Nucleic Acids Res. 2014;42:D966-74. "
    "HPO terms, labels, synonyms, layperson synonyms, definitions and IS_A relationships are as published, "
    "unaltered; this file holds the active terms only, and leaves out {omitted} definitions that carry third-party "
    "disease identifiers. "
    "Disease-phenotype annotations and gene associations come from Orphanet (https://www.orpha.net), CC BY 4.0; "
    "changes: Orphanet rows only, frequencies mapped to numeric midpoints and clamped. "
    "PhenoTrace computes its derived values (information content, ancestor sets, depth) when it loads this file. "
    "Research use only; not for diagnosis."
)

# A definition that cites OMIM is left out rather than edited: HPO content ships unaltered, and no OMIM text ships.
_OMIM_ANY = re.compile(r"omim", re.IGNORECASE)


def published_definition(definition: str) -> str:
    return "" if _OMIM_ANY.search(definition) else definition


def build(mode: str = "A", f_missing: float = F_MISSING_DEFAULT) -> tuple[dict, dict]:
    terms, is_a, hpo_version = load_hpo(RAW / "hp.json")
    rows, hpoa_version = read_rows(RAW / "phenotype.hpoa")
    ann = build_annotations(rows, terms, mode, f_missing, hpoa_version)
    genes, gene_edges = build_genes(read_gene_rows(RAW / "genes_to_disease.txt"), set(ann.diseases), mode)
    hpo_ids = sorted(terms)
    dis_ids = sorted(ann.diseases)
    hpo_release = hpo_version.rstrip("/").split("/")[-2] if "/" in hpo_version else hpo_version
    seed = {
        "attribution": ATTRIBUTION.format(hpo=hpo_release, hpoa=hpoa_version,
                                          omitted=sum(1 for h in hpo_ids if not published_definition(terms[h].definition)
                                                      and terms[h].definition)),
        "mode": mode,
        "etl_version": ETL_VERSION,
        "phenotypes": {
            "hpo_id": hpo_ids,
            "label": [terms[h].label for h in hpo_ids],
            "synonyms": ["|".join(terms[h].synonyms) for h in hpo_ids],
            "lay": ["|".join(terms[h].lay) for h in hpo_ids],
            "definition": [published_definition(terms[h].definition) for h in hpo_ids],
        },
        "is_a": {"child": [s for s, _ in is_a], "parent": [o for _, o in is_a]},
        "diseases": {"canonical_id": dis_ids, "name": [ann.diseases[d] for d in dis_ids]},
        "has_phenotype": {
            "disease": [r[0] for r in ann.has_phenotype],
            "hpo_id": [r[1] for r in ann.has_phenotype],
            "freq": [r[2] for r in ann.has_phenotype],
            "freq_imputed": [r[3] for r in ann.has_phenotype],
        },
        "excludes": {"disease": [d for d, _ in ann.excludes], "hpo_id": [h for _, h in ann.excludes]},
        "genes": {"ncbi_gene_id": list(genes), "symbol": list(genes.values())},
        "associated_gene": {
            "disease": [e[0] for e in gene_edges],
            "ncbi_gene_id": [e[1] for e in gene_edges],
            "assoc_type": [e[2] for e in gene_edges],
        },
    }
    counts = {
        "phenotypes": len(hpo_ids),
        "is_a": len(is_a),
        "diseases": len(dis_ids),
        "has_phenotype": len(ann.has_phenotype),
        "excludes": len(ann.excludes),
        "genes": len(genes),
        "associated_gene": len(gene_edges),
        "lay_terms": sum(1 for h in hpo_ids if terms[h].lay),
        "freq_imputed": sum(1 for r in ann.has_phenotype if r[3]),
        "quarantined_pairs": sum(1 for c in ann.conflicts if c["kind"] == "positive_and_not_same_term"),
        "rejected_rows": len(ann.rejects),
        "zero_pooled_pairs": ann.zero_pooled,
    }
    return seed, {"conflicts": ann.conflicts, "rejects": ann.rejects, "counts": counts}


def encode(seed: dict) -> bytes:
    text = json.dumps(seed, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    blob = bytearray(gzip.compress(text.encode("utf-8"), compresslevel=9, mtime=0))
    blob[9] = 255  # gzip header OS byte: zlib writes the build platform (19 macOS, 3 Linux); 255 = unknown, same everywhere
    return bytes(blob)


def manifest_for(blob: bytes, mode: str, counts: dict) -> dict:
    lock = load_lock()
    inputs = {name: {"sha256": lock[name]["sha256"], "bytes": lock[name]["bytes"], "version": lock[name]["version"]}
              for name in ("hp.json", "phenotype.hpoa", "genes_to_disease.txt")}
    return {
        "etl_version": ETL_VERSION,
        "mode": mode,
        "seed_file": f"seed-mode-{mode.lower()}.json.gz",
        "seed_sha256": hashlib.sha256(blob).hexdigest(),
        "seed_bytes": len(blob),
        "counts": counts,
        "inputs": inputs,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", default="A", choices=["A", "B"])
    ap.add_argument("--out", default=str(BUILD))
    args = ap.parse_args()
    seed, report = build(args.mode)
    blob = encode(seed)
    out = pathlib.Path(args.out)
    out = out if out.is_absolute() else ROOT / out
    out.mkdir(parents=True, exist_ok=True)
    (out / f"seed-mode-{args.mode.lower()}.json.gz").write_bytes(blob)
    manifest = manifest_for(blob, args.mode, report["counts"])
    (out / "manifest.json").write_text(json.dumps(manifest, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    write_jsonl(BUILD / "merge_conflicts.jsonl", report["conflicts"])
    write_jsonl(BUILD / "rejects.jsonl", report["rejects"])
    print(json.dumps({"seed_sha256": manifest["seed_sha256"], "seed_bytes": len(blob), **report["counts"]}, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())

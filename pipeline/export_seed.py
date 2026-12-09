"""Build the columnar seed and its manifest (plan §2.6).

Usage: python3 -I pipeline/export_seed.py [--mode A] [--out data/build]
Writes <out>/seed-mode-a.json.gz (matches contracts/seed.schema.json) and <out>/manifest.json,
plus data/build/merge_conflicts.jsonl and data/build/rejects.jsonl. Byte-identical across runs:
gzip mtime=0, json sort_keys, compact separators. The seed goes to data/seed/ only after M0-12.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import pathlib
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import BUILD, ETL_VERSION, F_MISSING_DEFAULT, RAW, ROOT, load_lock, write_jsonl  # noqa: E402
from genes import build_genes, read_gene_rows  # noqa: E402
from ic import compute_ic  # noqa: E402
from parse_hpo import load_hpo  # noqa: E402
from parse_hpoa import build_annotations, read_rows  # noqa: E402

ATTRIBUTION = (
    "Contains data from the Human Phenotype Ontology (HPO, release {hpo}; https://hpo.jax.org) and "
    "HPO annotations (phenotype.hpoa version {hpoa}), used under the HPO licence. Disease-phenotype "
    "annotations and gene associations in this file come from Orphanet (https://www.orpha.net), CC BY 4.0. "
    "Changes: subset to active terms and Orphanet rows; frequencies mapped to numeric midpoints and clamped; "
    "glosses are the first definition sentence; derived fields ic, b, depth, n_children and anc added. "
    "Research use only; not for diagnosis."
)


def build(mode: str = "A", f_missing: float = F_MISSING_DEFAULT) -> tuple[dict, dict]:
    terms, is_a, hpo_version = load_hpo(RAW / "hp.json")
    rows, hpoa_version = read_rows(RAW / "phenotype.hpoa")
    ann = build_annotations(rows, terms, mode, f_missing, hpoa_version)
    genes, gene_edges = build_genes(read_gene_rows(RAW / "genes_to_disease.txt"), set(ann.diseases), mode)
    ic = compute_ic(terms, ann.has_phenotype, len(ann.diseases))
    hpo_ids = sorted(terms)
    dis_ids = sorted(ann.diseases)
    hpo_release = hpo_version.rstrip("/").split("/")[-2] if "/" in hpo_version else hpo_version
    seed = {
        "attribution": ATTRIBUTION.format(hpo=hpo_release, hpoa=hpoa_version),
        "mode": mode,
        "etl_version": ETL_VERSION,
        "phenotypes": {
            "hpo_id": hpo_ids,
            "label": [terms[h].label for h in hpo_ids],
            "synonyms": ["|".join(terms[h].synonyms) for h in hpo_ids],
            "lay": ["|".join(terms[h].lay) for h in hpo_ids],
            "gloss": [terms[h].gloss for h in hpo_ids],
            "ic": [ic[h][0] for h in hpo_ids],
            "b": [ic[h][1] for h in hpo_ids],
            "depth": [terms[h].depth for h in hpo_ids],
            "n_children": [terms[h].n_children for h in hpo_ids],
            "anc": [terms[h].anc for h in hpo_ids],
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
    return gzip.compress(text.encode("utf-8"), compresslevel=9, mtime=0)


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

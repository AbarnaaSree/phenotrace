"""Associated genes from genes_to_disease.txt (plan §2.5, D14).

Mode A keeps rows whose disease_id starts with ORPHA: AND whose source is Orphanet
en_product6. Edge (:Disease)-[:ASSOCIATED_GENE {assoc_type}]->(:Gene), deduped on
(disease, ncbi_gene_id); only genes linked to a disease in the seed are kept.
"""
from __future__ import annotations

import pathlib

ORPHANET_SOURCE = "en_product6"


def _keep(disease: str, source: str, mode: str) -> bool:
    if disease.startswith("ORPHA:"):
        return ORPHANET_SOURCE in source
    return mode == "B" and disease.startswith("OMIM:")


def build_genes(rows: list[list[str]], disease_ids: set[str], mode: str = "A"
                ) -> tuple[dict[str, str], list[tuple[str, str, str]]]:
    """rows: [ncbi_gene_id, gene_symbol, association_type, disease_id, source]."""
    genes: dict[str, str] = {}
    links: dict[tuple[str, str], str] = {}
    for gid, sym, assoc, did, source in rows:
        if not _keep(did, source, mode) or did not in disease_ids:
            continue
        genes.setdefault(gid, sym)
        links.setdefault((did, gid), assoc)
    edges = sorted((d, g, a) for (d, g), a in links.items())
    return dict(sorted(genes.items())), edges


def read_gene_rows(path: pathlib.Path) -> list[list[str]]:
    out = []
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.rstrip("\n")
            if not line or line.startswith("ncbi_gene_id"):
                continue
            cols = line.split("\t")
            if len(cols) == 5:
                out.append(cols)
    return out

"""Case cohort from the pinned phenopacket-store release (plan §6.2).

python3 -I benchmark/cohort.py
Reads (untrusted, never extracted): data/raw/all_phenopackets.zip, data/raw/mondo.sssom.tsv,
data/raw/phenotype.hpoa (reference column only, for the cited / not-cited breakdown).
Writes:
  benchmark/manifest/cases.csv          frozen case manifest (all packets, before mode filtering; no OMIM strings)
  benchmark/results/public/cohort.json  counts and exclusions with reasons
  data/build/cohort.jsonl               eligible Mode A cases with phenotypes and gold (gitignored)
"""
from __future__ import annotations

import collections
import csv
import hashlib
import json
import pathlib
import re
import sys
import zipfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import oracle  # noqa: E402

ROOT = oracle.ROOT
RAW = ROOT / "data/raw"
SPLIT_SALT = "phenotrace-split-v1"
DEV_PERCENT = 30
PMID = re.compile(r"PMID:\d+")


def split_of(paper: str) -> str:
    """Dev 30% / Test 70% by paper: sha256(salt|PMID) bucket. All cases from one paper share a split."""
    h = int(hashlib.sha256(f"{SPLIT_SALT}|{paper}".encode()).hexdigest()[:8], 16)
    return "dev" if h % 100 < DEV_PERCENT else "test"


def omim_to_orpha() -> dict[str, list[str]]:
    """OMIM -> Mondo -> Orphanet over skos:exactMatch rows only."""
    mondo_omim: dict[str, set[str]] = collections.defaultdict(set)
    mondo_orpha: dict[str, set[str]] = collections.defaultdict(set)
    with open(RAW / "mondo.sssom.tsv", encoding="utf-8") as fh:
        rows = csv.reader((ln for ln in fh if not ln.startswith("#")), delimiter="\t")
        header = next(rows)
        s, p, o = header.index("subject_id"), header.index("predicate_id"), header.index("object_id")
        for r in rows:
            if r[p] != "skos:exactMatch":
                continue
            if r[o].startswith("OMIM:"):
                mondo_omim[r[s]].add(r[o])
            elif r[o].startswith("Orphanet:"):
                mondo_orpha[r[s]].add("ORPHA:" + r[o].split(":", 1)[1])
    out: dict[str, set[str]] = collections.defaultdict(set)
    for m, omims in mondo_omim.items():
        for om in omims:
            out[om] |= mondo_orpha.get(m, set())
    return {k: sorted(v) for k, v in out.items()}


def hpoa_cited_pmids() -> set[str]:
    cited: set[str] = set()
    with open(RAW / "phenotype.hpoa", encoding="utf-8") as fh:
        for ln in fh:
            if ln.startswith("#") or ln.startswith("database_id"):
                continue
            cols = ln.rstrip("\n").split("\t")
            if len(cols) > 4:
                cited.update(PMID.findall(cols[4]))
    return cited


def read_packet(raw: bytes) -> dict:
    p = json.loads(raw)
    feats = p.get("phenotypicFeatures") or []
    obs = sorted({f["type"]["id"] for f in feats if not f.get("excluded")})
    excl = sorted({f["type"]["id"] for f in feats if f.get("excluded")})
    golds, genes = set(), set()
    for it in p.get("interpretations") or []:
        dx = it.get("diagnosis") or {}
        if dx.get("disease", {}).get("id"):
            golds.add(dx["disease"]["id"])
        for gi in dx.get("genomicInterpretations") or []:
            sym = (((gi.get("variantInterpretation") or {}).get("variationDescriptor") or {}).get("geneContext") or {}).get("symbol")
            sym = sym or (gi.get("gene") or {}).get("symbol")
            if sym:
                genes.add(sym)
    refs = [r.get("id", "") for r in (p.get("metaData") or {}).get("externalReferences") or []]
    pmids = sorted({r for r in refs if PMID.fullmatch(r)})
    return {"id": p.get("id", ""), "obs": obs, "excl": excl, "golds": sorted(golds), "genes": sorted(genes), "pmids": pmids}


def main() -> int:
    g = oracle.load_graph()
    mapping = omim_to_orpha()
    cited = hpoa_cited_pmids()
    zpath = RAW / "all_phenopackets.zip"
    lock = json.loads((ROOT / "pipeline/sources.lock.json").read_text(encoding="utf-8"))
    reasons: collections.Counter[str] = collections.Counter()
    manifest, cases = [], []
    dropped_terms = 0
    with zipfile.ZipFile(zpath) as z:
        for name in sorted(n for n in z.namelist() if n.endswith(".json")):
            pk = read_packet(z.read(name))
            known_obs = [h for h in pk["obs"] if h in g.label]
            known_excl = [h for h in pk["excl"] if h in g.label and not any(h in g.anc[o] for o in known_obs)]
            dropped_terms += len(pk["obs"]) - len(known_obs)
            paper = pk["pmids"][0] if pk["pmids"] else "nopaper:" + name.split("/")[1]
            split = split_of(paper)
            reason = ""
            if len(known_obs) < 2:
                reason = "fewer than 2 present terms"
            elif len(pk["golds"]) != 1:
                reason = "not exactly one gold disease"
            general = not reason
            orpha = mapping.get(pk["golds"][0], []) if general else []
            if general and not orpha:
                reason = "gold has no exact Orphanet mapping"
            elif general and len(orpha) > 1:
                reason = "gold maps to several Orphanet diseases"
            elif general and orpha[0] not in g.name:
                reason = "Orphanet gold absent from the Mode A seed"
            mode_a = general and not reason
            reasons[reason or "eligible (Mode A)"] += 1
            manifest.append({"case_id": pk["id"], "file": name, "paper": paper, "split": split,
                             "general_eligible": int(general), "mode_a_eligible": int(mode_a),
                             "gold_mode_a": orpha[0] if mode_a else "", "reason": reason})
            if mode_a:
                cases.append({"case_id": pk["id"], "paper": paper, "split": split, "observed": known_obs,
                              "excluded": known_excl, "gold": orpha[0], "gold_genes": pk["genes"],
                              "paper_cited_in_hpoa": paper in cited})
    mdir = ROOT / "benchmark/manifest"
    mdir.mkdir(parents=True, exist_ok=True)
    with open(mdir / "cases.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(manifest[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(manifest)
    split_counts = collections.Counter(c["split"] for c in cases)
    papers = collections.Counter((c["split"], c["paper"]) for c in cases)
    counts = {
        "source": {"file": "all_phenopackets.zip", "sha256": lock["sources"]["all_phenopackets.zip"]["sha256"],
                   "mapping": "packet disease ID -> Mondo -> Orphanet, skos:exactMatch only (mondo.sssom.tsv)"},
        "packets": len(manifest),
        "general_eligible": sum(m["general_eligible"] for m in manifest),
        "mode_a_eligible": len(cases),
        "mode_a_fraction_of_general": round(len(cases) / max(1, sum(m["general_eligible"] for m in manifest)), 4),
        "mode_a_by_split": dict(sorted(split_counts.items())),
        "mode_a_papers_by_split": dict(sorted(collections.Counter(s for s, _ in papers).items())),
        "mode_a_cases_paper_cited_in_hpoa": sum(c["paper_cited_in_hpoa"] for c in cases),
        "mode_a_cases_with_gold_gene": sum(bool(c["gold_genes"]) for c in cases),
        "present_terms_dropped_not_in_hpo_release": dropped_terms,
        "reasons": dict(sorted(reasons.items())),
    }
    out = ROOT / "benchmark/results/public"
    out.mkdir(parents=True, exist_ok=True)
    (out / "cohort.json").write_text(json.dumps(counts, indent=1) + "\n", encoding="utf-8")
    with open(ROOT / "data/build/cohort.jsonl", "w", encoding="utf-8") as fh:
        for c in cases:
            fh.write(json.dumps(c, separators=(",", ":")) + "\n")
    print(json.dumps(counts, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())

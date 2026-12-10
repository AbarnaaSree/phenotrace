"""Metrics, paper-clustered bootstrap and the public report (plan §6.6).

python3 -I benchmark/stats.py --split test [--out benchmark/results/public]
Reads data/build/bench_<split>.jsonl. Writes summary.json, summary.md, per_case.csv (Mode A, no OMIM IDs).
"""
from __future__ import annotations

import argparse
import csv
import json
import pathlib
import random
import statistics
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SYSTEMS = ["Ours", "B1", "B3", "B4"]
NAMES = {"Ours": "PhenoTrace (Relate WASM)", "B1": "B1 exact-term overlap", "B3": "B3 BM25 (labels)",
         "B4": "B4 Resnik BMA"}
BOOT = 2000
BOOT_SEED = 20261209
D12 = ("Mode A is retrieval against Orphanet expert profiles on published case reports; "
       "we cannot rule out that curators used the same papers.")


def hit(r: int | None, k: int) -> float:
    return 1.0 if r is not None and r <= k else 0.0


def rr10(r: int | None) -> float:
    return 1.0 / r if r is not None and r <= 10 else 0.0


def metrics(rows: list[dict], sysname: str, key: str = "pess") -> dict:
    ranks = [x["systems"][sysname][key] for x in rows]
    gene = [x["systems"][sysname]["gene_rank"] for x in rows if x["has_gold_gene"]]
    n = len(ranks)
    return {
        "n": n,
        "R@1": sum(hit(r, 1) for r in ranks) / n, "R@5": sum(hit(r, 5) for r in ranks) / n,
        "R@10": sum(hit(r, 10) for r in ranks) / n, "MRR@10": sum(rr10(r) for r in ranks) / n,
        "coverage": sum(r is not None for r in ranks) / n,
        "gene_n": len(gene),
        "gene_R@1": sum(hit(r, 1) for r in gene) / max(1, len(gene)),
        "gene_R@5": sum(hit(r, 5) for r in gene) / max(1, len(gene)),
    }


def bootstrap_diff(rows: list[dict], a: str, b: str) -> dict:
    """Paper-clustered bootstrap of R@1(a) - R@1(b): resample papers with replacement."""
    by_paper: dict[str, list[tuple[float, float]]] = {}
    for x in rows:
        by_paper.setdefault(x["paper"], []).append((hit(x["systems"][a]["pess"], 1), hit(x["systems"][b]["pess"], 1)))
    papers = sorted(by_paper)
    rnd = random.Random(BOOT_SEED)
    diffs = []
    for _ in range(BOOT):
        sa = sb = n = 0.0
        for p in (rnd.choice(papers) for _ in papers):
            for ha, hb in by_paper[p]:
                sa, sb, n = sa + ha, sb + hb, n + 1
        diffs.append((sa - sb) / n)
    diffs.sort()
    point = sum(ha - hb for v in by_paper.values() for ha, hb in v) / len(rows)
    return {"contrast": f"R@1 {a} - {b}", "point": point, "ci95": [diffs[int(0.025 * BOOT)], diffs[int(0.975 * BOOT) - 1]],
            "resamples": BOOT, "clusters": len(papers), "seed": BOOT_SEED}


def verdict(p: dict) -> str:
    lo, hi = p["ci95"]
    if lo > 0:
        return "improvement over B4"
    if hi < 0:
        return "worse than B4"
    return "no evidence of improvement over B4"


def pct(x: float) -> str:
    return f"{100 * x:.1f}%"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", choices=["dev", "test"], required=True)
    ap.add_argument("--out", default=str(ROOT / "benchmark/results/public"))
    args = ap.parse_args()
    if args.split != "test" and pathlib.Path(args.out).resolve() == (ROOT / "benchmark/results/public").resolve():
        raise SystemExit("refusing: benchmark/results/public holds the frozen Test result; pass --out for Dev")
    rows = [json.loads(ln) for ln in (ROOT / f"data/build/bench_{args.split}.jsonl").read_text(encoding="utf-8").splitlines()]
    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    summary: dict = {"split": args.split, "mode": "A", "d12": D12, "rank": "pessimistic (D11)", "regimes": {}}
    for reg in ("A", "B"):
        rr = [x for x in rows if x["regime"] == reg]
        summary["regimes"][reg] = {
            "cases": len(rr), "papers": len({x["paper"] for x in rr}),
            "systems": {s: metrics(rr, s) for s in SYSTEMS},
            "optimistic": {s: metrics(rr, s, "opt") for s in SYSTEMS},
            "by_citation": {c: {s: metrics(sub, s) for s in SYSTEMS}
                            for c, sub in (("paper cited in HPOA", [x for x in rr if x["paper_cited_in_hpoa"]]),
                                           ("paper not cited in HPOA", [x for x in rr if not x["paper_cited_in_hpoa"]]))
                            if sub},
        }
    rb = [x for x in rows if x["regime"] == "B"]
    summary["primary"] = bootstrap_diff(rb, "Ours", "B4")
    summary["primary"]["verdict"] = verdict(summary["primary"])
    summary["secondary"] = [bootstrap_diff([x for x in rows if x["regime"] == reg], "Ours", s)
                            for reg in ("A", "B") for s in ("B1", "B3", "B4") if not (reg == "B" and s == "B4")]
    for sec, reg in zip(summary["secondary"], ["A", "A", "A", "B", "B"]):
        sec["regime"] = reg
    tr = [x["transform"] for x in rb if x["transform"]]
    summary["regime_b_transform"] = {k: sum(t[k] for t in tr) for k in ("replaced", "lost_to_pruning", "excluded_dropped")}
    ms = sorted(x["ms"] for x in rows)
    summary["engine_rank_ms_node"] = {"p50": statistics.median(ms), "p95": ms[int(0.95 * len(ms)) - 1], "n": len(ms)}
    (out / "summary.json").write_text(json.dumps(summary, indent=1) + "\n", encoding="utf-8")
    with open(out / "per_case.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(["case_id", "paper", "regime", "gold_orpha", "paper_cited_in_hpoa", "has_gold_gene", "candidates"]
                   + [f"{s}_{k}" for s in SYSTEMS for k in ("pess", "opt", "gene_rank")])
        for x in rows:
            w.writerow([x["case_id"], x["paper"], x["regime"], x["gold"], int(x["paper_cited_in_hpoa"]), int(x["has_gold_gene"]), x["candidates"]]
                       + [("" if x["systems"][s][k] is None else x["systems"][s][k]) for s in SYSTEMS for k in ("pess", "opt", "gene_rank")])
    (out / "summary.md").write_text(render(summary), encoding="utf-8")
    print(render(summary))
    return 0


def render(s: dict) -> str:
    lines = [f"# Benchmark results: Mode A, {s['split']} split", "", f"> {s['d12']}", "",
             "Generated by `benchmark/stats.py` from `data/build/bench_" + s["split"] + ".jsonl`; do not edit by hand.",
             "Rank = pessimistic rank (D11): 1 + the number of other diseases scoring at least as high.", ""]
    for reg, title in (("A", "Regime A (as curated)"), ("B", "Regime B (synthetic coarsening)")):
        r = s["regimes"][reg]
        lines += [f"## {title}", "", f"{r['cases']} cases from {r['papers']} papers.", "",
                  "| System | R@1 | R@5 | R@10 | MRR@10 | Coverage | Gene R@1 | Gene R@5 | R@1 (optimistic) |",
                  "|---|---|---|---|---|---|---|---|---|"]
        for k, m in r["systems"].items():
            o = r["optimistic"][k]
            lines.append(f"| {NAMES[k]} | {pct(m['R@1'])} | {pct(m['R@5'])} | {pct(m['R@10'])} | {m['MRR@10']:.3f} | "
                         f"{pct(m['coverage'])} | {pct(m['gene_R@1'])} | {pct(m['gene_R@5'])} | {pct(o['R@1'])} |")
        lines += ["", "Descriptive breakdown by whether the paper is cited anywhere in HPOA (R@1):", "",
                  "| Subset | n | " + " | ".join(NAMES[k] for k in SYSTEMS) + " |", "|---|---|" + "---|" * len(SYSTEMS)]
        for c, ms in r["by_citation"].items():
            lines.append(f"| {c} | {ms['Ours']['n']} | " + " | ".join(pct(ms[k]["R@1"]) for k in SYSTEMS) + " |")
        lines.append("")
    p = s["primary"]
    lines += ["## Primary contrast (pre-registered)", "",
              f"{p['contrast']}, Regime B: {100 * p['point']:+.1f} points "
              f"(paper-clustered bootstrap 95% CI {100 * p['ci95'][0]:+.1f} to {100 * p['ci95'][1]:+.1f}; "
              f"{p['resamples']} resamples over {p['clusters']} papers).", "", f"Verdict (pre-registered rule): **{verdict(p)}**", "",
              "## Secondary contrasts", "",
              "| Regime | Contrast | Point | 95% CI |", "|---|---|---|---|"]
    for x in s["secondary"]:
        lines.append(f"| {x['regime']} | {x['contrast']} | {100 * x['point']:+.1f} | "
                     f"{100 * x['ci95'][0]:+.1f} to {100 * x['ci95'][1]:+.1f} |")
    t = s["regime_b_transform"]
    e = s["engine_rank_ms_node"]
    lines += ["", f"Regime B transform totals: {t['replaced']} terms replaced by a parent, {t['lost_to_pruning']} present "
              f"terms lost to pruning, {t['excluded_dropped']} ruled-out terms dropped as contradictions.", "",
              f"Engine time per case during the benchmark (Node, Query 2 over all candidates, 4 engine shards and the baseline pool running at once, so not a latency receipt; see docs/m0-receipts.json): p50 {e['p50']:.0f} ms, p95 {e['p95']:.0f} ms "
              f"(n = {e['n']}).", ""]
    return "\n".join(lines)


if __name__ == "__main__":
    sys.exit(main())

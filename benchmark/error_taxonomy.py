"""Dev-only error taxonomy and exploratory ablations for the README limitations (plan Phase 8).

EXPLORATORY: run on the Dev split only, after the frozen Test run; nothing here changes the pre-registered result.
python3 -I benchmark/error_taxonomy.py -> benchmark/results/public/dev_error_taxonomy.json
"""
from __future__ import annotations

import collections
import json
import multiprocessing
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import metrics  # noqa: E402
import oracle  # noqa: E402
import run  # noqa: E402

_G: oracle.Graph | None = None


def _init() -> None:
    global _G
    _G = oracle.load_graph()


def _one(r: dict) -> dict:
    g = _G
    assert g is not None
    full = oracle.rank_case(g, r["observed"], r["excluded"])
    sc = {x["id"]: x["score"] for x in full["ranked"]}
    pess, _ = metrics.gold_ranks(sc, r["gold"])
    no_excl = oracle.rank_case(g, r["observed"], [])
    pess_ne, _ = metrics.gold_ranks({x["id"]: x["score"] for x in no_excl["ranked"]}, r["gold"])
    gold = next((x for x in full["ranked"] if x["id"] == r["gold"]), None)
    top = full["ranked"][0] if full["ranked"] else None
    n_terms_gold = sum(1 for rows in g.ann.values() for d, _ in rows if d == r["gold"])
    n_terms_top = sum(1 for rows in g.ann.values() for d, _ in rows if top and d == top["id"])
    return {"regime": r["regime"], "pess": pess, "pess_no_excl": pess_ne, "n_obs": len(r["observed"]),
            "n_excl": len(r["excluded"]), "gold_neg": gold["neg"] if gold else None,
            "gold_exact_hits": sum(1 for w in gold["witnesses"] if w["hops"] == 0 and w["dir"] == "up") if gold else 0,
            "gold_profile_terms": n_terms_gold, "top_profile_terms": n_terms_top}


def category(x: dict) -> str:
    if x["pess"] == 1:
        return "hit at rank 1"
    if x["pess"] is None:
        return "gold has no witness (unranked)"
    if x["pess_no_excl"] is not None and x["pess_no_excl"] < x["pess"]:
        return "ruled-out penalties pushed the gold down"
    if x["gold_exact_hits"] == 0:
        return "no exact term match; only ancestor/descendant matches"
    if x["top_profile_terms"] > 2 * max(1, x["gold_profile_terms"]):
        return "outranked by a disease with a much larger profile"
    return "other"


def main() -> int:
    rows = run.build_inputs(oracle.load_graph(), "dev")
    with multiprocessing.Pool(initializer=_init) as pool:
        res = list(pool.imap(_one, rows, chunksize=8))
    out: dict = {"split": "dev", "exploratory": True,
                 "note": "Dev only, after the frozen Test run; does not change the pre-registered result."}
    for reg in ("A", "B"):
        rr = [x for x in res if x["regime"] == reg]
        cats = collections.Counter(category(x) for x in rr)
        n = len(rr)
        out[reg] = {
            "cases": n,
            "categories": {k: {"n": v, "share": round(v / n, 4)} for k, v in cats.most_common()},
            "ablation_without_ruled_out": {
                "R@1_with": round(sum(1 for x in rr if x["pess"] == 1) / n, 4),
                "R@1_without": round(sum(1 for x in rr if x["pess_no_excl"] == 1) / n, 4),
                "cases_with_ruled_out": sum(1 for x in rr if x["n_excl"]),
                "median_ruled_out_terms": sorted(x["n_excl"] for x in rr)[n // 2],
            },
        }
    path = oracle.ROOT / "benchmark/results/public/dev_error_taxonomy.json"
    path.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(out, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())

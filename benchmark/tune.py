"""Dev-only tuning of the main system over the §5.8 grid (gamma x epsExcl; f_missing is a no-op in Mode A
because no Orphanet frequency is imputed: freq_imputed = 0). Uses oracle.py, which matched the WASM gold ranks on
every Dev input (run.py oracle_check). Selection: Dev R@1 (pessimistic) summed over both regimes; ties -> plan default per parameter.

python3 -I benchmark/tune.py   -> benchmark/tuning_ours.json
"""
from __future__ import annotations

import json
import multiprocessing
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import metrics  # noqa: E402
import oracle  # noqa: E402
import run  # noqa: E402

GRID = [{"gamma": gm, "epsExcl": ee} for gm in (0.8, 0.9, 1.0) for ee in (1e-3, 1e-5)]
DEFAULT = {"gamma": 0.9, "epsExcl": 1e-5}
_G: oracle.Graph | None = None


def _init() -> None:
    global _G
    _G = oracle.load_graph()


def _one(args: tuple[dict, dict]) -> int:
    r, params = args
    assert _G is not None
    rk = oracle.rank_case(_G, r["observed"], r["excluded"], params)
    pess, _ = metrics.gold_ranks({x["id"]: x["score"] for x in rk["ranked"]}, r["gold"])
    return 1 if pess == 1 else 0


def main() -> int:
    rows = run.build_inputs(oracle.load_graph(), "dev")
    res = []
    with multiprocessing.Pool(initializer=_init) as pool:
        for p in GRID:
            hits = sum(pool.imap(_one, [(r, p) for r in rows], chunksize=16))
            res.append({**p, "dev_r1_hits": hits, "n": len(rows)})
            print(res[-1], flush=True)
    best = max(res, key=lambda x: (x["dev_r1_hits"], x["epsExcl"] == DEFAULT["epsExcl"], x["gamma"] == DEFAULT["gamma"]))
    out = {"selected": {"gamma": best["gamma"], "epsExcl": best["epsExcl"]}, "grid": res,
           "selected_by": "Dev R@1 (pessimistic), both regimes; ties keep the plan default per parameter",
           "f_missing": "no-op in Mode A (0 imputed frequencies)"}
    (oracle.ROOT / "benchmark/tuning_ours.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print(out["selected"])
    return 0


if __name__ == "__main__":
    sys.exit(main())

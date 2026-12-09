"""Run every system on one split (plan §6). Dev may be run freely; Test runs once, after the prereg-v1 tag.

python3 -I benchmark/run.py --split dev     # tunes B3 on Dev, writes benchmark/tuning.json
python3 -I benchmark/run.py --split test    # frozen Test run; refuses without the tag or if already run
Writes data/build/bench_<split>.jsonl (per case x regime x system), then calls stats.py for the report.
"""
from __future__ import annotations

import argparse
import json
import multiprocessing
import pathlib
import subprocess
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent / "baselines"))
import metrics  # noqa: E402
import oracle  # noqa: E402
import regimes  # noqa: E402
import systems  # noqa: E402

ROOT = oracle.ROOT
BUILD = ROOT / "data/build"
WEB = ROOT / "apps/web"
B3_GRID = [(k1, b) for k1 in (0.9, 1.2, 1.5, 2.0) for b in (0.5, 0.75, 1.0)]
SHARDS = 4
_P: systems.Profiles | None = None


def build_inputs(g: oracle.Graph, split: str) -> list[dict]:
    rows = []
    for line in (BUILD / "cohort.jsonl").read_text(encoding="utf-8").splitlines():
        c = json.loads(line)
        if c["split"] != split:
            continue
        base = {k: c[k] for k in ("case_id", "paper", "gold", "gold_genes", "paper_cited_in_hpoa")}
        rows.append({**base, "regime": "A", "observed": c["observed"], "excluded": c["excluded"], "transform": None})
        obs, excl, st = regimes.coarsen(g, c["case_id"], c["observed"], c["excluded"])
        rows.append({**base, "regime": "B", "observed": obs, "excluded": excl, "transform": st})
    for r in rows:
        r["key"] = f'{r["case_id"]}|{r["regime"]}'
    return rows


def run_ours(rows: list[dict]) -> dict[str, dict]:
    with tempfile.TemporaryDirectory() as tmp:
        inp = pathlib.Path(tmp) / "in.jsonl"
        inp.write_text("".join(json.dumps({k: r[k] for k in ("key", "observed", "excluded", "gold", "gold_genes")}) + "\n"
                               for r in rows), encoding="utf-8")
        procs = [subprocess.Popen(["node", "scripts/bench.ts", str(inp), f"{tmp}/out{i}.jsonl", str(i), str(SHARDS)],
                                  cwd=WEB) for i in range(SHARDS)]
        if any(p.wait() != 0 for p in procs):
            raise SystemExit("bench.ts failed")
        out = {}
        for i in range(SHARDS):
            for line in pathlib.Path(f"{tmp}/out{i}.jsonl").read_text(encoding="utf-8").splitlines():
                x = json.loads(line)
                out[x["key"]] = x
    return out


def _init() -> None:
    global _P
    _P = systems.Profiles(oracle.load_graph())


def _baselines(args: tuple[dict, list[tuple[float, float]]]) -> dict:
    r, grid = args
    assert _P is not None
    obs = r["observed"]
    res: dict[str, dict] = {}
    scored = {"B1": systems.b1_overlap(_P, obs), "B4": systems.b4_resnik(_P, obs)}
    for k1, b in grid:
        scored[f"B3@{k1},{b}"] = systems.b3_bm25(_P, obs, k1, b)
    for name, sc in scored.items():
        pess, opt = metrics.gold_ranks(sc, r["gold"])
        res[name] = {"pess": pess, "opt": opt,
                     "gene_rank": metrics.best_gene_rank(metrics.gene_scores(sc, _P.g.genes_of), r["gold_genes"])}
    return {"key": r["key"], "systems": res}


def oracle_check(g: oracle.Graph, rows: list[dict], ours: dict[str, dict]) -> int:
    """Dev only: oracle.py gold ranks must equal the WASM ranks for every case (parity on the cohort)."""
    bad = 0
    for r in rows:
        rk = oracle.rank_case(g, r["observed"], r["excluded"])
        sc = {x["id"]: x["score"] for x in rk["ranked"]}
        if metrics.gold_ranks(sc, r["gold"]) != (ours[r["key"]]["pess"], ours[r["key"]]["opt"]):
            bad += 1
    return bad


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", choices=["dev", "test"], required=True)
    args = ap.parse_args()
    tuning_path = ROOT / "benchmark/tuning.json"
    if args.split == "test":
        tag = subprocess.run(["git", "rev-parse", "-q", "--verify", "refs/tags/prereg-v1"], cwd=ROOT, capture_output=True)
        if tag.returncode != 0:
            raise SystemExit("refusing: tag prereg-v1 missing (commit PREREGISTRATION.md and tag it first)")
        diff = subprocess.run(["git", "diff", "--quiet", "prereg-v1", "--", "benchmark/PREREGISTRATION.md"], cwd=ROOT)
        if diff.returncode != 0:
            raise SystemExit("refusing: PREREGISTRATION.md changed since prereg-v1")
        if (BUILD / "bench_test.jsonl").exists():
            raise SystemExit("refusing: the frozen Test run already happened (data/build/bench_test.jsonl)")
        grid = [tuple(json.loads(tuning_path.read_text(encoding="utf-8"))["B3"])]
    else:
        grid = B3_GRID
    g = oracle.load_graph()
    rows = build_inputs(g, args.split)
    print(f"{args.split}: {len(rows)} case x regime inputs", flush=True)
    ours = run_ours(rows)
    with multiprocessing.Pool(initializer=_init) as pool:
        base = {x["key"]: x["systems"] for x in pool.imap(_baselines, [(r, grid) for r in rows], chunksize=8)}
    if args.split == "dev":
        mism = oracle_check(g, rows, ours)
        print(f"oracle vs WASM gold-rank mismatches on dev: {mism}", flush=True)
        best = max(grid, key=lambda kb: sum(1 for r in rows if base[r["key"]][f"B3@{kb[0]},{kb[1]}"]["pess"] == 1))
        tuning_path.write_text(json.dumps({"B3": list(best), "selected_by": "Dev R@1 (pessimistic), both regimes",
                                           "oracle_vs_wasm_dev_mismatches": mism}, indent=1) + "\n", encoding="utf-8")
    b3 = json.loads(tuning_path.read_text(encoding="utf-8"))["B3"]
    with open(BUILD / f"bench_{args.split}.jsonl", "w", encoding="utf-8") as fh:
        for r in rows:
            o = ours[r["key"]]
            sysres = {"Ours": {"pess": o["pess"], "opt": o["opt"], "gene_rank": o["gene_rank"]},
                      "B1": base[r["key"]]["B1"], "B3": base[r["key"]][f"B3@{b3[0]},{b3[1]}"], "B4": base[r["key"]]["B4"]}
            fh.write(json.dumps({**{k: r[k] for k in ("case_id", "paper", "regime", "gold", "paper_cited_in_hpoa",
                                                       "transform")},
                                 "has_gold_gene": bool(r["gold_genes"]), "candidates": o["candidates"], "ms": o["ms"],
                                 "systems": sysres}) + "\n")
    print(f"wrote data/build/bench_{args.split}.jsonl", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

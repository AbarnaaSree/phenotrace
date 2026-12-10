"""Run every system on one split (plan §6). Dev may be run freely; Test runs once, after the prereg-v1 tag.

python3 -I benchmark/run.py --split dev     # Dev; tunes B3 only if benchmark/tuning.json is absent or --retune
python3 -I benchmark/run.py --split test    # frozen Test run; refuses without the tag or if already run
Writes data/build/bench_<split>.jsonl (per case x regime x system); benchmark/stats.py turns it into the report.
"""
from __future__ import annotations

import argparse
import json
import multiprocessing
import os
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
# Every benchmark run (Dev and Test, oracle and Node engine) scores the pre-registered seed, which
# pipeline/export_prereg_seed.py rebuilds byte-identically; the app's own seed has a different layout.
PREREG_SEED = ROOT / "data/build/seed-mode-a.prereg.json.gz"
os.environ["PT_SEED"] = str(PREREG_SEED)
BUILD = ROOT / "data/build"
WEB = ROOT / "apps/web"
B3_GRID = [(k1, b) for k1 in (0.9, 1.2, 1.5, 2.0) for b in (0.5, 0.75, 1.0)]
SHARDS = 4
# Pinned by benchmark/PREREGISTRATION.md (prereg-v1): Test refuses to run on anything else.
PINNED = {
    "benchmark/manifest/cases.csv": "f9f8e910afba37e268f8725cb9c4e44f9f0c4bcf26a7e82ba068bce3415305ce",
    "seed": "29525945b4e0ac0b5d8a7291015b6969aa7f463cf99bc1e2829869dbc761d075",
}
PINNED_B3 = [0.9, 0.5]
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
            raise SystemExit("bench.ts failed outside a case (boot or I/O)")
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
    ap.add_argument("--reproduce", action="store_true", help="re-run the frozen Test protocol (make reproduce)")
    ap.add_argument("--retune", action="store_true", help="Dev only: overwrite benchmark/tuning.json")
    args = ap.parse_args()
    if not PREREG_SEED.exists():
        raise SystemExit(f"no {PREREG_SEED.name}: run python3 -I pipeline/export_prereg_seed.py (make reproduce does)")
    tuning_path = ROOT / "benchmark/tuning.json"
    if args.split == "test":
        tag = subprocess.run(["git", "rev-parse", "-q", "--verify", "refs/tags/prereg-v1"], cwd=ROOT, capture_output=True)
        if tag.returncode != 0:
            raise SystemExit("refusing: tag prereg-v1 missing (run git fetch --tags; a tarball or --no-tags clone lacks it)")
        diff = subprocess.run(["git", "diff", "--quiet", "prereg-v1", "--", "benchmark/PREREGISTRATION.md"], cwd=ROOT)
        if diff.returncode != 0:
            raise SystemExit("refusing: PREREGISTRATION.md changed since prereg-v1")
        committed = ROOT / "benchmark/results/public/summary.json"
        done = committed.exists() and json.loads(committed.read_text(encoding="utf-8")).get("split") == "test"
        if (done or (BUILD / "bench_test.jsonl").exists()) and not args.reproduce:
            raise SystemExit("refusing: the frozen Test run already happened; use --reproduce (make reproduce)")
        import hashlib
        seed = oracle.default_seed_path()
        for name, want in PINNED.items():
            path = seed if name == "seed" else ROOT / name
            got = hashlib.sha256(path.read_bytes()).hexdigest()
            if got != want:
                raise SystemExit(f"refusing: {name} sha256 {got[:12]} differs from the pre-registered {want[:12]}")
        b3 = json.loads(tuning_path.read_text(encoding="utf-8"))["B3"]
        if b3 != PINNED_B3 or oracle.DEFAULT_PARAMS["gamma"] != 0.8:
            raise SystemExit("refusing: tuning differs from the pre-registered values")
        grid = [tuple(b3)]
    else:
        grid = B3_GRID
    g = oracle.load_graph()
    rows = build_inputs(g, args.split)
    print(f"{args.split}: {len(rows)} case x regime inputs", flush=True)
    ours = run_ours(rows)
    with multiprocessing.Pool(initializer=_init) as pool:
        base = {x["key"]: x["systems"] for x in pool.imap(_baselines, [(r, grid) for r in rows], chunksize=8)}
    if args.split == "dev" and tuning_path.exists() and not args.retune:
        mism = oracle_check(g, rows, ours)
        print(f"oracle vs WASM gold-rank mismatches on dev: {mism} (tuning kept; pass --retune to overwrite)", flush=True)
    elif args.split == "dev":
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

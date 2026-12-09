"""Deterministic parity inputs (plan §4.3): 200 generated cases + the named fixtures + presets.

python3 -I benchmark/parity_cases.py --out data/build/parity_cases.json
Each case: {"name", "observed", "excluded"}. Expected values come from oracle.py, not from here.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import random
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import oracle  # noqa: E402

GENERATED = 200


def generated(g: oracle.Graph, rnd: random.Random) -> list[dict]:
    by_disease: dict[str, list[str]] = {}
    for t, rows in g.ann.items():
        for d, _ in rows:
            by_disease.setdefault(d, []).append(t)
    diseases = sorted(d for d, ts in by_disease.items() if len(ts) >= 3)
    terms = sorted(g.ids)
    out = []
    for i in range(GENERATED):
        d = rnd.choice(diseases)
        own = sorted(by_disease[d])
        obs = rnd.sample(own, min(len(own), rnd.randint(2, 6)))
        obs = [rnd.choice(g.parents.get(o, [o])) if rnd.random() < 0.3 else o for o in obs]  # imprecision
        if rnd.random() < 0.5:
            obs.append(rnd.choice(terms))  # noise
        excl = []
        if rnd.random() < 0.6:
            excl = [t for t in rnd.sample(terms, rnd.randint(1, 3)) if not any(t in g.anc[o] for o in obs)]
        out.append({"name": f"gen{i:03d}", "target": d, "observed": sorted(set(obs)), "excluded": sorted(set(excl))})
    return out


def rise_fixture(g: oracle.Graph, rnd: random.Random) -> dict | None:
    """A disease at positive rank >= 151 that ruled-out penalties lift to final rank 1."""
    for _ in range(400):
        d0 = rnd.choice(sorted(g.name))
        own = [t for t, rows in g.ann.items() if any(d == d0 for d, _ in rows)]
        if len(own) < 2:
            continue
        obs = sorted({g.parents[o][0] if g.parents.get(o) else o for o in rnd.sample(own, 2)})
        r = oracle.rank_case(g, obs, [])
        ids = [x["id"] for x in r["ranked"]]
        if len(ids) < 160:
            continue
        target = ids[150]
        target_terms = set()
        for t, rows in g.ann.items():
            if any(d == target for d, _ in rows):
                target_terms |= g.anc[t]
        above = set(ids[:151]) - {target}
        cand: dict[str, int] = {}
        for t, rows in g.ann.items():
            if t in target_terms or any(t in g.anc[o] or o in g.anc[t] for o in obs):
                continue
            n = sum(1 for d, f in rows if d in above and f >= 0.5)
            if n:
                cand[t] = n
        excl = []
        for t, _ in sorted(cand.items(), key=lambda kv: (-kv[1], kv[0]))[:40]:
            excl.append(t)
            fin = oracle.rank_case(g, obs, excl)
            top = fin["ranked"][0]
            if top["id"] == target and top["rank"] == 1:
                return {"name": "rise_151_to_1", "target": target, "observed": obs, "excluded": sorted(excl)}
    return None


def fixtures(g: oracle.Graph, rnd: random.Random) -> list[dict]:
    multi = next(t for t in sorted(g.ids) if len(g.parents.get(t, [])) >= 2 and g.ann.get(t))
    excl_hit_term = sorted(g.excl_by_term)[0]
    # plan §4.3 says depth >= 14; the deepest term by shortest IS_A path is 13, so take the deepest annotated one
    deep = max(sorted(t for t in g.ids if g.ann.get(t) or g.parents.get(t)), key=lambda t: g.depth[t])
    shallow = next(t for t in sorted(g.ids) if g.depth[t] == 1)
    child = next(t for t in sorted(g.ids) if g.depth[t] >= 4)
    parent = sorted(g.parents[child])[0]
    hallmark = ["HP:0001249", "HP:0001250", "HP:0001252", "HP:0001263"]
    fx = [
        {"name": "empty_ruled_out", "observed": hallmark, "excluded": []},
        {"name": "ruled_out_only", "observed": [], "excluded": ["HP:0001250"]},
        {"name": "multi_parent_dag", "observed": [multi], "excluded": []},
        {"name": "disease_exclusion_hit", "observed": [excl_hit_term], "excluded": []},
        {"name": "contradiction", "observed": [child], "excluded": [parent]},
        {"name": "zero_matches", "observed": [shallow], "excluded": []},
        {"name": "deep_term", "observed": [deep], "excluded": []},
        {"name": "top10_tie_group", "observed": hallmark, "excluded": ["HP:0000365"]},
    ]
    rise = rise_fixture(g, rnd)
    if rise is None:
        raise SystemExit("could not construct the rank-151-to-1 fixture")
    return fx + [rise]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--presets", default=str(oracle.ROOT / "apps/web/src/data/presets.json"))
    args = ap.parse_args()
    g = oracle.load_graph()
    rnd = random.Random(20261209)
    cases = fixtures(g, rnd) + generated(g, rnd)
    p = pathlib.Path(args.presets)
    if p.exists():
        for pr in (lambda j: j if isinstance(j, list) else j.get("presets", []))(json.loads(p.read_text(encoding="utf-8"))):
            if all(h in g.label for h in pr.get("observed", []) + pr.get("excluded", [])):
                cases.append({"name": "preset:" + pr["preset_id"], "observed": pr["observed"], "excluded": pr.get("excluded", [])})
    for c in cases:
        contra = oracle.contradictions(g, c["observed"], c["excluded"])
        if contra:
            c["expect"] = {"contradictions": contra}
            continue
        r = oracle.rank_case(g, c["observed"], c["excluded"])
        c["expect"] = {"candidates": r["candidates"], "baseline": r["baseline"], "genes": r["genes"],
                       "ranked": [{k: x[k] for k in ("id", "score", "neg", "rank", "tie_size", "witnesses")} for x in r["ranked"]]}
    pathlib.Path(args.out).write_text(json.dumps(cases, separators=(",", ":")), encoding="utf-8")
    print(f"{len(cases)} cases -> {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Six demo presets from the Dev split only (plan §6.7).

Rules: gold in the Mode A graph; target in the top 3 by pessimistic rank and not tied; at least two presets whose
ruled-out findings lift the target's pessimistic rank; 3-8 present and at most 12 ruled-out findings; one preset per paper and per disease.
Writes apps/web/src/data/presets.json ({preset_id, title, observed, excluded, target_id, target_gene, citation}).
python3 -I benchmark/presets.py
"""
from __future__ import annotations

import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import metrics  # noqa: E402
import oracle  # noqa: E402

OUT = oracle.ROOT / "apps/web/src/data/presets.json"
FIXTURE = oracle.ROOT / "benchmark/fixtures/presets_expected.json"  # judge.sh step 4


def title(g: oracle.Graph, obs: list[str]) -> str:
    o_min = [o for o in obs if not any(o != u and o in g.anc[u] for u in obs)]
    names = [g.label[o] for o in sorted(o_min, key=lambda o: (-g.ic[o], o))[:3]]
    return ", ".join(names[:-1]) + " and " + names[-1] if len(names) > 1 else names[0]


def main() -> int:
    g = oracle.load_graph()
    cases = [json.loads(ln) for ln in (oracle.ROOT / "data/build/cohort.jsonl").read_text(encoding="utf-8").splitlines()]
    picked_with_excl, picked_plain = [], []
    seen_papers, seen_gold = set(), set()
    for c in sorted((c for c in cases if c["split"] == "dev"), key=lambda c: c["case_id"]):
        if not 3 <= len(c["observed"]) <= 8 or len(c["excluded"]) > 12 or c["paper"] in seen_papers or c["gold"] in seen_gold:
            continue
        r = oracle.rank_case(g, c["observed"], c["excluded"])
        sc = {x["id"]: x["score"] for x in r["ranked"]}
        pess, opt = metrics.gold_ranks(sc, c["gold"])
        if pess is None or pess > 3 or pess != opt:
            continue
        moved = False
        if c["excluded"]:
            r0 = oracle.rank_case(g, c["observed"], [])
            before = metrics.gold_ranks({x["id"]: x["score"] for x in r0["ranked"]}, c["gold"])[0]
            moved = before is None or before > pess  # ruled-out findings lift the target
        bucket = picked_with_excl if moved else picked_plain
        if (moved and len(picked_with_excl) < 3) or (not moved and len(picked_plain) < 3):
            genes = [s for s in c["gold_genes"] if s in g.genes_of.get(c["gold"], [])] or c["gold_genes"]
            bucket.append({"title": title(g, c["observed"]), "observed": c["observed"], "excluded": c["excluded"],
                           "target_id": c["gold"], "target_gene": genes[0] if genes else "",
                           "citation": c["paper"], "_rank": pess, "_moved": moved})
            seen_papers.add(c["paper"])
            seen_gold.add(c["gold"])
        if len(picked_with_excl) >= 3 and len(picked_plain) >= 3:
            break
    presets = picked_with_excl[:3] + picked_plain[:3]
    if len(presets) < 6 or sum(p["_moved"] for p in presets) < 2:
        raise SystemExit(f"only {len(presets)} presets met the rules")
    out = [{"preset_id": f"p{i + 1}", **{k: v for k, v in p.items() if not k.startswith("_")}} for i, p in enumerate(presets)]
    OUT.write_text("[\n" + ",\n".join("  " + json.dumps(p) for p in out) + "\n]\n", encoding="utf-8")
    expected = []
    for p, o in zip(presets, out):
        r = oracle.rank_case(g, p["observed"], p["excluded"])
        expected.append({"preset_id": o["preset_id"], "target_id": p["target_id"], "target_rank": p["_rank"],
                         "top3_tie_groups": oracle.tie_groups(r["ranked"], 3), "candidates": r["candidates"]})
    FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    FIXTURE.write_text(json.dumps(expected, indent=1) + "\n", encoding="utf-8")
    for p in presets:
        print(p["target_id"], g.name[p["target_id"]][:50], "rank", p["_rank"], "excl-moves" if p["_moved"] else "",
              len(p["observed"]), len(p["excluded"]), p["title"])
    return 0


if __name__ == "__main__":
    sys.exit(main())

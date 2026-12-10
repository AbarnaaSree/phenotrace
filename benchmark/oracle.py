"""Reference scorer: plan §5 implemented directly over the seed JSON (stdlib only).

Ground truth for the Relate WASM Query 2 (db/queries/02_rank.cypher). It reproduces the
Cypher's exact semantics, including the details §5 leaves implicit:
- up matches need t.depth >= 2 even at hops = 0; hops = shortest IS_A distance, max 16;
- down matches need o.depth >= 2 and 1..3 hops;
- the epsMiss floor does not apply to disease-level exclusion hits;
- an exclusion hit is a witness, so a disease can rank on exclusion witnesses alone;
- witness tie-break: exclusion first, then larger q, fewer hops, smaller HPO ID;
- ruled-out F = max freq over annotations to e or any descendant of e (any depth);
- display order = score (rounded to 9 dp) desc, id asc; rank = pessimistic rank (D11) on scores rounded to 9 dp.

CLI: python3 -I benchmark/oracle.py --case case.json [--seed path] [--all]
case.json: {"observed": [...], "excluded": [...]} -> JSON on stdout.
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import os
import pathlib
import sys
from collections import deque

ROOT = pathlib.Path(__file__).resolve().parent.parent
DEFAULT_PARAMS = {"epsMiss": 0.01, "epsExcl": 1e-5, "gamma": 0.8, "topK": 10, "topGenes": 5}  # gamma: Dev-tuned (§5.8)
MAX_UP, MAX_DOWN = 16, 3
ROUND = 9


def default_seed_path() -> pathlib.Path:
    if os.environ.get("PT_SEED"):  # benchmark/run.py pins the pre-registered seed this way
        return (ROOT / os.environ["PT_SEED"]).resolve()  # relative paths are from the repo root
    for p in (ROOT / "data/seed/seed-mode-a.json.gz", ROOT / "data/build/seed-mode-a.json.gz"):
        if p.exists():
            return p
    raise SystemExit("no seed found in data/seed/ or data/build/ (run make seed)")


ROOT_TERM, EPS = "HP:0000001", 0.005


def derived_columns(seed: dict) -> dict[str, list]:
    """ic, b, depth, n_children and anc for each phenotype, from the seed's IS_A edges and annotations.

    The seed ships HPO content unaltered, so these are computed here (and, independently, in
    apps/web/src/worker/derive.ts): anc is the reflexive ancestor set, depth the shortest IS_A hops from the root
    (99 if unreachable), |D(h)| the diseases annotated to h or a descendant, ic = -ln(max(|D|, 1) / N_D),
    b = |D| / N_D clamped to [EPS, 1 - EPS] (plan §2.4).
    """
    ids = seed["phenotypes"]["hpo_id"]
    parents: dict[str, list[str]] = {h: [] for h in ids}
    kids: dict[str, list[str]] = {}
    n_children = dict.fromkeys(ids, 0)
    for c, p in zip(seed["is_a"]["child"], seed["is_a"]["parent"]):
        parents[c].append(p)
        kids.setdefault(p, []).append(c)
        n_children[p] += 1
    depth = dict.fromkeys(ids, 99)
    if ROOT_TERM in depth:
        depth[ROOT_TERM] = 0
        queue = deque([ROOT_TERM])
        while queue:
            x = queue.popleft()
            for k in kids.get(x, []):
                if depth[k] == 99:
                    depth[k] = depth[x] + 1
                    queue.append(k)
    memo: dict[str, frozenset[str]] = {}

    def ancestors(t: str) -> frozenset[str]:
        stack = [t]
        while stack:  # iterative post-order, so deep chains cannot hit the recursion limit
            x = stack[-1]
            todo = [p for p in parents[x] if p not in memo]
            if todo:
                stack.extend(todo)
                continue
            stack.pop()
            if x not in memo:
                acc = {x}
                for p in parents[x]:
                    acc |= memo[p]
                memo[x] = frozenset(acc)
        return memo[t]

    anc = {h: ancestors(h) for h in ids}
    by_disease: dict[str, set[str]] = {}
    hp = seed["has_phenotype"]
    for d, h in zip(hp["disease"], hp["hpo_id"]):
        by_disease.setdefault(d, set()).add(h)
    count: dict[str, int] = {}
    for hs in by_disease.values():
        for a in set().union(*(anc[h] for h in hs)):
            count[a] = count.get(a, 0) + 1
    n_d = len(seed["diseases"]["canonical_id"])
    k = [count.get(h, 0) for h in ids]
    return {
        "ic": [-math.log(max(x, 1) / n_d) for x in k],
        "b": [min(1.0 - EPS, max(EPS, x / n_d)) for x in k],
        "depth": [depth[h] for h in ids],
        "n_children": [n_children[h] for h in ids],
        "anc": [sorted(anc[h]) for h in ids],
    }


class Graph:
    """Indexes over the columnar seed (contracts/seed.schema.json)."""

    def __init__(self, seed: dict):
        ph = seed["phenotypes"]
        if "ic" not in ph:
            ph = {**ph, **derived_columns(seed)}
        self.ids = ph["hpo_id"]
        self.label = dict(zip(ph["hpo_id"], ph["label"]))
        self.ic = dict(zip(ph["hpo_id"], ph["ic"]))
        self.b = dict(zip(ph["hpo_id"], ph["b"]))
        self.depth = dict(zip(ph["hpo_id"], ph["depth"]))
        self.n_children = dict(zip(ph["hpo_id"], ph["n_children"]))
        self.anc = {h: frozenset(a) for h, a in zip(ph["hpo_id"], ph["anc"])}
        self.parents: dict[str, list[str]] = {}
        self.children: dict[str, list[str]] = {}
        for c, p in zip(seed["is_a"]["child"], seed["is_a"]["parent"]):
            self.parents.setdefault(c, []).append(p)
            self.children.setdefault(p, []).append(c)
        self.name = dict(zip(seed["diseases"]["canonical_id"], seed["diseases"]["name"]))
        self.ann: dict[str, list[tuple[str, float]]] = {}  # term -> [(disease, freq)]
        hp = seed["has_phenotype"]
        for d, h, f in zip(hp["disease"], hp["hpo_id"], hp["freq"]):
            self.ann.setdefault(h, []).append((d, f))
        self.excl_by_term: dict[str, list[str]] = {}
        for d, h in zip(seed["excludes"]["disease"], seed["excludes"]["hpo_id"]):
            self.excl_by_term.setdefault(h, []).append(d)
        sym = dict(zip(seed["genes"]["ncbi_gene_id"], seed["genes"]["symbol"]))
        self.genes_of: dict[str, list[str]] = {}
        for d, g in zip(seed["associated_gene"]["disease"], seed["associated_gene"]["ncbi_gene_id"]):
            self.genes_of.setdefault(d, []).append(sym[g])

    def hops(self, start: str, step: dict[str, list[str]], max_hops: int) -> dict[str, int]:
        """Shortest hop counts from start along `step` edges, 0..max_hops (start included at 0)."""
        dist = {start: 0}
        queue = deque([start])
        while queue:
            x = queue.popleft()
            if dist[x] == max_hops:
                continue
            for y in step.get(x, []):
                if y not in dist:
                    dist[y] = dist[x] + 1
                    queue.append(y)
        return dist

    def descendants_or_self(self, e: str) -> set[str]:
        return set(self.hops(e, self.children, 10 ** 6))


def antichains(g: Graph, obs: list[str], excl: list[str]) -> tuple[list[str], list[str]]:
    obs_set, excl_set = set(obs), set(excl)
    o_min = [o for o in obs_set if not any(o2 != o and o in g.anc[o2] for o2 in obs_set)]
    e_min = [e for e in excl_set if not any(e2 != e and e2 in g.anc[e] for e2 in excl_set)]
    return sorted(o_min), sorted(e_min)


def contradictions(g: Graph, obs: list[str], excl: list[str]) -> list[dict]:
    out = []
    for o in sorted(set(obs)):
        for e in sorted(set(excl)):
            if e in g.anc[o]:
                out.append({"observed_id": o, "excluded_id": e, "path": shortest_up_path(g, o, e)})
    return out


def shortest_up_path(g: Graph, o: str, e: str) -> list[str]:
    prev: dict[str, str | None] = {o: None}
    queue = deque([o])
    while queue:
        x = queue.popleft()
        if x == e:
            break
        for p in sorted(g.parents.get(x, [])):
            if p not in prev:
                prev[p] = x
                queue.append(p)
    path: list[str] = []
    x: str | None = e
    while x is not None:
        path.append(x)
        x = prev[x]
    return path[::-1]


def witness_candidates(g: Graph, o: str, p: dict) -> dict[str, tuple]:
    """Best match per disease for one present finding: disease -> (sort key, witness)."""
    rows = []
    for t, h in g.hops(o, g.parents, MAX_UP).items():
        if g.depth[t] < 2:
            continue
        for d, f in g.ann.get(t, []):
            q = f if h == 0 else f * (p["gamma"] ** (h - 1)) / g.n_children[t]
            rows.append((d, t, h, "up", q, False))
    if g.depth[o] >= 2:
        for t, h in g.hops(o, g.children, MAX_DOWN).items():
            if h == 0:
                continue
            for d, f in g.ann.get(t, []):
                rows.append((d, t, h, "down", f * (p["gamma"] ** h), False))
    for t in g.anc[o]:
        for d in g.excl_by_term.get(t, []):
            rows.append((d, t, 0, "disease_excludes", p["epsExcl"], True))
    best: dict[str, tuple] = {}
    for d, t, h, direction, q, hit in rows:
        if not hit and q < p["epsMiss"]:
            q = p["epsMiss"]
        key = (0 if hit else 1, -q, h, t)
        if d not in best or key < best[d][0]:
            best[d] = (key, {"obs": o, "obs_label": g.label[o], "matched": t, "matched_label": g.label[t],
                             "hops": h, "dir": direction, "q": q, "delta": math.log(q / p["epsMiss"])})
    return best


def penalties(g: Graph, e: str) -> dict[str, float]:
    best_f: dict[str, float] = {}
    for t in g.descendants_or_self(e):
        for d, f in g.ann.get(t, []):
            if f > best_f.get(d, -1.0):
                best_f[d] = f
    out = {}
    for d, f in best_f.items():
        lval = math.log(1.0 - f) - math.log(1.0 - g.b[e])
        if lval < 0.0:
            out[d] = lval
    return out


def pessimistic(scores: list[float]) -> tuple[list[int], list[int]]:
    """Pessimistic rank and tie size for each score (rounded to ROUND decimals)."""
    rounded = [round(s, ROUND) for s in scores]
    counts: dict[float, int] = {}
    for r in rounded:
        counts[r] = counts.get(r, 0) + 1
    at_least, running = {}, 0
    for r in sorted(counts, reverse=True):
        running += counts[r]
        at_least[r] = running
    return [at_least[r] for r in rounded], [counts[r] for r in rounded]


def rank_case(g: Graph, obs: list[str], excl: list[str], params: dict | None = None) -> dict:
    p = {**DEFAULT_PARAMS, **(params or {})}
    o_min, e_min = antichains(g, obs, excl)
    baseline = 0.0
    for o in o_min:
        baseline = baseline + math.log(p["epsMiss"]) + g.ic[o]
    pos: dict[str, float] = {}
    neg: dict[str, float] = {}
    wit: dict[str, list[dict]] = {}
    for o in o_min:
        for d, (_, w) in witness_candidates(g, o, p).items():
            pos[d] = pos.get(d, 0.0) + w["delta"]
            wit.setdefault(d, []).append(w)
    for e in e_min:
        for d, lval in penalties(g, e).items():
            neg[d] = neg.get(d, 0.0) + lval
    ranked = []
    for d, ws in wit.items():
        n = neg.get(d, 0.0)
        ranked.append({"id": d, "name": g.name[d], "score": baseline + pos[d] + n, "neg": n,
                       "witnesses": sorted(ws, key=lambda w: w["obs"])})
    ranked.sort(key=lambda x: (-round(x["score"], ROUND), x["id"]))  # ties on 9 dp (D11), then id
    ranks, ties = pessimistic([x["score"] for x in ranked])
    for x, r, t in zip(ranked, ranks, ties):
        x["rank"], x["tie_size"] = r, t
    return {"candidates": len(ranked), "baseline": baseline, "ranked": ranked,
            "genes": gene_rollup(g, ranked, p["topGenes"])}


def gene_rollup(g: Graph, ranked: list[dict], top: int) -> list[dict]:
    best: dict[str, dict] = {}
    for x in ranked:  # already score desc, id asc: first hit per gene is its top disease
        for sym in g.genes_of.get(x["id"], []):
            best.setdefault(sym, {"symbol": sym, "score": x["score"], "via": x["id"]})
    return sorted(best.values(), key=lambda v: (-round(v["score"], ROUND), v["symbol"]))[:top]


def tie_groups(ranked: list[dict], k: int = 10) -> list[list[str]]:
    """Sets of IDs per distinct score among the top k positions (order inside a group not compared)."""
    groups: dict[float, list[str]] = {}
    for x in ranked[:k]:
        groups.setdefault(round(x["score"], ROUND), []).append(x["id"])
    return [sorted(v) for _, v in sorted(groups.items(), key=lambda kv: -kv[0])]


def load_graph(path: pathlib.Path | None = None) -> Graph:
    with gzip.open(path or default_seed_path(), "rt", encoding="utf-8") as fh:
        return Graph(json.load(fh))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--case", required=True)
    ap.add_argument("--seed")
    ap.add_argument("--all", action="store_true", help="return every ranked disease, not only topK")
    args = ap.parse_args()
    case = json.loads(pathlib.Path(args.case).read_text(encoding="utf-8"))
    g = load_graph(pathlib.Path(args.seed) if args.seed else None)
    obs, excl = case.get("observed", []), case.get("excluded", [])
    contra = contradictions(g, obs, excl)
    if contra:
        print(json.dumps({"contradictions": contra}, indent=1))
        return 0
    r = rank_case(g, obs, excl, case.get("params"))
    k = DEFAULT_PARAMS["topK"]
    out = {"candidates": r["candidates"], "baseline": r["baseline"], "genes": r["genes"],
           "tie_groups_top10": tie_groups(r["ranked"], k),
           "diseases": r["ranked"] if args.all else r["ranked"][:k]}
    print(json.dumps(out, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())

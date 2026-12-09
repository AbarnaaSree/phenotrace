"""Input regimes (plan §6.4). A = as curated; B = synthetic coarsening.

Regime B: n = number of present terms; take floor(n/2) eligible terms (a parent with depth > 2 exists) in
sha256(seed|case|term) order and replace each by its smallest-ID parent with depth > 2. Then drop duplicates
and terms that became an ancestor of another present term (counted as lost to pruning), and drop ruled-out
terms that became an ancestor of a present term (they would contradict).
"""
from __future__ import annotations

import hashlib

import oracle

REGIME_SEED = "phenotrace-regime-b-v1"


def coarsen(g: oracle.Graph, case_id: str, obs: list[str], excl: list[str]) -> tuple[list[str], list[str], dict]:
    def parent_of(t: str) -> str | None:
        ps = sorted(p for p in g.parents.get(t, []) if g.depth[p] > 2)
        return ps[0] if ps else None

    eligible = [t for t in obs if parent_of(t)]
    eligible.sort(key=lambda t: hashlib.sha256(f"{REGIME_SEED}|{case_id}|{t}".encode()).hexdigest())
    chosen = set(eligible[: len(obs) // 2])
    replaced = sorted({parent_of(t) if t in chosen else t for t in obs})  # type: ignore[misc]
    kept = [t for t in replaced if not any(t != u and t in g.anc[u] for u in replaced)]
    excl_kept = [e for e in excl if not any(e in g.anc[o] for o in kept)]
    stats = {"replaced": len(chosen), "lost_to_pruning": len(obs) - len(kept), "excluded_dropped": len(excl) - len(excl_kept)}
    return kept, excl_kept, stats

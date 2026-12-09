"""Ranks and metrics shared by every system (plan §6.6). Pessimistic rank is the headline (D11)."""
from __future__ import annotations

ROUND = 9


def gold_ranks(scores: dict[str, float], gold: str) -> tuple[int | None, int | None]:
    """(pessimistic, optimistic) rank of gold among ranked diseases; None when gold is unranked (a miss)."""
    if gold not in scores:
        return None, None
    s = round(scores[gold], ROUND)
    higher = sum(1 for v in scores.values() if round(v, ROUND) > s)
    ties = sum(1 for v in scores.values() if round(v, ROUND) == s)
    return higher + ties, higher + 1


def gene_scores(scores: dict[str, float], genes_of: dict[str, list[str]]) -> dict[str, float]:
    out: dict[str, float] = {}
    for d, s in scores.items():
        for sym in genes_of.get(d, []):
            if s > out.get(sym, float("-inf")):
                out[sym] = s
    return out


def best_gene_rank(gscores: dict[str, float], gold_genes: list[str]) -> int | None:
    ranks = [gold_ranks(gscores, x)[0] for x in gold_genes]
    ranks = [r for r in ranks if r is not None]
    return min(ranks) if ranks else None

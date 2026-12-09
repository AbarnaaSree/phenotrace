"""Baselines B1, B3, B4 (plan §6.5) over the same Mode A graph and disease universe as the main system.

Each returns {disease_id: score} for the diseases it can rank (score > 0); everything else is unranked (a miss).
None of them uses ruled-out findings: the published methods have no such input.
"""
from __future__ import annotations

import math
from collections import Counter

import oracle


class Profiles:
    """Disease -> annotated terms, plus BM25 statistics, computed once per graph."""

    def __init__(self, g: oracle.Graph):
        self.g = g
        self.terms: dict[str, list[str]] = {}
        for t, rows in g.ann.items():
            for d, _ in rows:
                self.terms.setdefault(d, []).append(t)
        self.docs = {d: Counter(tok for t in ts for tok in tokens(g.label[t])) for d, ts in self.terms.items()}
        self.dl = {d: sum(c.values()) for d, c in self.docs.items()}
        self.avgdl = sum(self.dl.values()) / len(self.dl)
        df: Counter[str] = Counter()
        for c in self.docs.values():
            df.update(c.keys())
        n = len(self.docs)
        self.idf = {w: math.log(1 + (n - k + 0.5) / (k + 0.5)) for w, k in df.items()}
        self.postings: dict[str, list[str]] = {}
        for d, c in self.docs.items():
            for w in c:
                self.postings.setdefault(w, []).append(d)


def tokens(text: str) -> list[str]:
    out, word = [], []
    for ch in text.lower():
        if ch.isalnum():
            word.append(ch)
        elif word:
            out.append("".join(word))
            word = []
    if word:
        out.append("".join(word))
    return out


def b1_overlap(p: Profiles, obs: list[str]) -> dict[str, float]:
    """Exact-term overlap: count of present terms annotated exactly to the disease (no ontology)."""
    out: dict[str, float] = {}
    for o in set(obs):
        for d, _ in p.g.ann.get(o, []):
            out[d] = out.get(d, 0.0) + 1.0
    return out


def b3_bm25(p: Profiles, obs: list[str], k1: float = 1.2, b: float = 0.75) -> dict[str, float]:
    """Okapi BM25 over phenotype-label profiles; query = labels of the present terms."""
    q = Counter(tok for o in obs for tok in tokens(p.g.label[o]))
    out: dict[str, float] = {}
    for w, qf in q.items():
        idf = p.idf.get(w)
        if idf is None:
            continue
        for d in p.postings[w]:
            tf = p.docs[d][w]
            out[d] = out.get(d, 0.0) + qf * idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * p.dl[d] / p.avgdl))
    return out


def b4_resnik(p: Profiles, obs: list[str]) -> dict[str, float]:
    """Symmetric best-match-average Resnik: MICA over all common ancestors, unclamped IC from the seed."""
    g = p.g
    case = sorted(set(obs))
    anc_ic = [{a: g.ic[a] for a in g.anc[o]} for o in case]
    sim_cache: dict[str, list[float]] = {}

    def sims(t: str) -> list[float]:
        s = sim_cache.get(t)
        if s is None:
            s = [max((m[a] for a in g.anc[t] if a in m), default=0.0) for m in anc_ic]
            sim_cache[t] = s
        return s

    out: dict[str, float] = {}
    for d, ts in p.terms.items():
        rows = [sims(t) for t in ts]
        case_side = sum(max(r[i] for r in rows) for i in range(len(case))) / len(case)
        disease_side = sum(max(r) for r in rows) / len(rows)
        score = 0.5 * (case_side + disease_side)
        if score > 0:
            out[d] = score
    return out

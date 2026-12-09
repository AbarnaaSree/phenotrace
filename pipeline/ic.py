"""Information content and background frequency (plan §2.4).

|D(h)| = diseases annotated to h or any descendant (propagated through anc).
ic(h) = -ln(max(|D(h)|, 1) / N_D), unclamped.  b(h) = clamp(|D(h)| / N_D).
"""
from __future__ import annotations

import math

from common import clamp


def compute_ic(terms: dict, has_phenotype: list[tuple[str, str, float, bool]], n_diseases: int
               ) -> dict[str, tuple[float, float]]:
    by_disease: dict[str, set[str]] = {}
    for d, h, _, _ in has_phenotype:
        by_disease.setdefault(d, set()).add(h)
    count: dict[str, int] = {}
    for hs in by_disease.values():
        up: set[str] = set()
        for h in hs:
            up.update(terms[h].anc)
        for a in up:
            count[a] = count.get(a, 0) + 1
    out = {}
    for hid in terms:
        k = count.get(hid, 0)
        out[hid] = (-math.log(max(k, 1) / n_diseases), clamp(k / n_diseases))
    return out

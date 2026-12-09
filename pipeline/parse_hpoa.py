"""Parse phenotype.hpoa into disease annotations (plan §2.1, §2.2).

Rules implemented exactly as the §2.2 table:
- HP:0040280..84 -> 0.995, 0.895, 0.545, 0.17, 0.025
- HP:0040285 or qualifier NOT -> exclusion, no positive edge
- n% -> n/100; a/b (0 <= a <= b, b > 0) -> pool all ratio rows for the pair, zeros included:
  (Σa + 0.5)/(Σb + 1); pooled Σa = 0 -> no edge
- ratio rows beat ordinal/percent rows for the same pair
- a > b, b = 0, garbage -> reject (logged)
- missing -> f_missing, freq_imputed = true
- several ordinal/percent values -> median of the non-imputed values
- all frequencies clamp to [0.005, 0.995]
- same pair with a positive and a NOT row -> quarantine (no edges), logged
- positive term with an explicitly excluded ancestor -> kept, logged
"""
from __future__ import annotations

import pathlib
import re
import statistics
from dataclasses import dataclass, field

from common import EXCLUDED_FREQ, F_MISSING_DEFAULT, ORDINAL, clamp

_PCT = re.compile(r"^(\d+(?:\.\d+)?)%$")
_RATIO = re.compile(r"^(\d+)/(\d+)$")


@dataclass(frozen=True)
class Freq:
    kind: str  # 'value' | 'ratio' | 'excluded' | 'missing' | 'invalid'
    f: float | None = None
    a: int = 0
    b: int = 0


def parse_freq(raw: str) -> Freq:
    raw = (raw or "").strip()
    if not raw:
        return Freq("missing")
    if raw == EXCLUDED_FREQ:
        return Freq("excluded")
    if raw in ORDINAL:
        return Freq("value", ORDINAL[raw])
    m = _PCT.match(raw)
    if m:
        n = float(m.group(1))
        return Freq("value", clamp(n / 100)) if n <= 100 else Freq("invalid")
    m = _RATIO.match(raw)
    if m:
        a, b = int(m.group(1)), int(m.group(2))
        if b <= 0 or a > b:
            return Freq("invalid")
        return Freq("ratio", a=a, b=b)
    return Freq("invalid")


@dataclass
class _Pair:
    values: list[float] = field(default_factory=list)
    a: int = 0
    b: int = 0
    ratio_rows: int = 0
    positive_rows: int = 0
    negative: bool = False


@dataclass
class Annotations:
    diseases: dict[str, str]  # canonical_id -> name
    has_phenotype: list[tuple[str, str, float, bool]]  # (disease, hpo, freq, imputed)
    excludes: list[tuple[str, str]]
    conflicts: list[dict]
    rejects: list[dict]
    zero_pooled: int
    version: str


def _keep_row(db: str, mode: str) -> bool:
    if mode == "A":
        return db.startswith("ORPHA:")
    return db.startswith("ORPHA:") or db.startswith("OMIM:")


def resolve_pair(p: _Pair, f_missing: float) -> tuple[str, float | None, bool]:
    """Return ('positive', f, imputed) | ('exclude', None, False) | ('conflict'|'zero'|'none', None, False)."""
    if p.negative and p.positive_rows:
        return ("conflict", None, False)
    if p.negative:
        return ("exclude", None, False)
    if p.ratio_rows:
        if p.a == 0:
            return ("zero", None, False)
        return ("positive", clamp((p.a + 0.5) / (p.b + 1)), False)
    if p.values:
        return ("positive", clamp(statistics.median(p.values)), False)
    if p.positive_rows:
        return ("positive", clamp(f_missing), True)
    return ("none", None, False)


def read_rows(path: pathlib.Path) -> tuple[list[list[str]], str]:
    version, rows, header_seen = "", [], False
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.rstrip("\n")
            if line.startswith("#version:"):
                version = line.split(":", 1)[1].strip()
            if not header_seen:
                header_seen = line.startswith("database_id")
                continue
            if line:
                rows.append(line.split("\t"))
    return rows, version


def build_annotations(rows: list[list[str]], terms: dict, mode: str = "A",
                      f_missing: float = F_MISSING_DEFAULT, version: str = "") -> Annotations:
    diseases: dict[str, str] = {}
    pairs: dict[tuple[str, str], _Pair] = {}
    rejects: list[dict] = []
    for c in rows:
        db, name, qual, hpo, freq, aspect = c[0], c[1], c[2], c[3], c[7], c[10]
        if aspect != "P" or not _keep_row(db, mode):
            continue
        if hpo not in terms:
            rejects.append({"disease": db, "hpo_id": hpo, "frequency": freq, "reason": "inactive_or_unknown_term"})
            continue
        diseases.setdefault(db, name)
        pair = pairs.setdefault((db, hpo), _Pair())
        pf = parse_freq(freq)
        if qual == "NOT" or pf.kind == "excluded":
            pair.negative = True
        elif pf.kind == "invalid":
            rejects.append({"disease": db, "hpo_id": hpo, "frequency": freq, "reason": "invalid_frequency"})
        else:
            pair.positive_rows += 1
            if pf.kind == "ratio":
                pair.ratio_rows += 1
                pair.a += pf.a
                pair.b += pf.b
            elif pf.kind == "value":
                pair.values.append(pf.f)
    has_phen, excludes, conflicts, zero = [], [], [], 0
    for (db, hpo), p in sorted(pairs.items()):
        kind, f, imputed = resolve_pair(p, f_missing)
        if kind == "positive":
            has_phen.append((db, hpo, f, imputed))
        elif kind == "exclude":
            excludes.append((db, hpo))
        elif kind == "conflict":
            conflicts.append({"disease": db, "hpo_id": hpo, "kind": "positive_and_not_same_term"})
        elif kind == "zero":
            zero += 1
    excl_by: dict[str, set[str]] = {}
    for db, hpo in excludes:
        excl_by.setdefault(db, set()).add(hpo)
    for db, hpo, _, _ in has_phen:
        hit = excl_by.get(db, set()) & (set(terms[hpo].anc) - {hpo})
        for e in sorted(hit):
            conflicts.append({"disease": db, "hpo_id": hpo, "excluded_ancestor": e,
                              "kind": "positive_with_excluded_ancestor_kept"})
    return Annotations(diseases, has_phen, excludes, conflicts, rejects, zero, version)

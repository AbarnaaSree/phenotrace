"""Parse hp.json (obographs) into active HPO terms (plan §2.1).

Per term: label, exact synonyms, layperson synonyms (`lay`), gloss (first definition
sentence with OMIM:\\d+ removed), parents, depth (shortest IS_A hops from HP:0000001),
n_children, and the reflexive ancestor set `anc`.
"""
from __future__ import annotations

import json
import os
import pathlib
import re
import sys
from collections import deque
from dataclasses import dataclass, field

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ROOT_TERM  # noqa: E402

PREFIX = "http://purl.obolibrary.org/obo/"
LAY = "http://purl.obolibrary.org/obo/hp#layperson"
_OMIM = re.compile(r"OMIM:\d+")
_SENT = re.compile(r"(?<=\.)\s")


@dataclass
class Term:
    hpo_id: str
    label: str
    synonyms: list[str]
    lay: list[str]
    gloss: str
    definition: str = ""
    parents: list[str] = field(default_factory=list)
    n_children: int = 0
    depth: int = 99
    anc: list[str] = field(default_factory=list)


def _curie(uri: str) -> str:
    return uri.replace(PREFIX, "").replace("_", ":", 1)


def make_gloss(definition: str) -> str:
    first = _SENT.split(definition, maxsplit=1)[0] if definition else ""
    without = _OMIM.sub("", first)
    return re.sub(r"\s{2,}", " ", without).replace(" .", ".").replace("()", "").strip()


def parse_terms(graph: dict) -> dict[str, Term]:
    terms: dict[str, Term] = {}
    for node in graph["nodes"]:
        meta = node.get("meta") or {}
        if "/HP_" not in node["id"] or node.get("type") != "CLASS" or meta.get("deprecated"):
            continue
        hid = _curie(node["id"])
        syns = meta.get("synonyms") or []
        exact = [s["val"] for s in syns if s.get("pred") == "hasExactSynonym"]
        lay = [s["val"] for s in syns if s.get("synonymType") == LAY]
        definition = (meta.get("definition") or {}).get("val", "")
        terms[hid] = Term(hid, node.get("lbl") or hid, exact, lay, make_gloss(definition), definition)
    return terms


def link(terms: dict[str, Term], graph: dict) -> list[tuple[str, str]]:
    """IS_A edges between active terms only; fills parents, n_children, depth and anc."""
    edges = sorted({
        (_curie(e["sub"]), _curie(e["obj"]))
        for e in graph["edges"]
        if e.get("pred") == "is_a"
    })
    is_a = [(s, o) for s, o in edges if s in terms and o in terms]
    kids: dict[str, list[str]] = {}
    for s, o in is_a:
        terms[s].parents.append(o)
        terms[o].n_children += 1
        kids.setdefault(o, []).append(s)
    if ROOT_TERM in terms:
        terms[ROOT_TERM].depth = 0
        queue = deque([ROOT_TERM])
        while queue:
            x = queue.popleft()
            for k in kids.get(x, []):
                if terms[k].depth == 99:
                    terms[k].depth = terms[x].depth + 1
                    queue.append(k)
    memo: dict[str, frozenset[str]] = {}

    def ancestors(t: str) -> frozenset[str]:
        if t not in memo:
            acc = {t}
            for p in terms[t].parents:
                acc |= ancestors(p)
            memo[t] = frozenset(acc)
        return memo[t]

    for t in terms:
        terms[t].anc = sorted(ancestors(t))
    return is_a


def load_hpo(path: pathlib.Path) -> tuple[dict[str, Term], list[tuple[str, str]], str]:
    doc = json.loads(path.read_text(encoding="utf-8"))
    graph = doc["graphs"][0]
    version = (graph.get("meta") or {}).get("version", "")
    terms = parse_terms(graph)
    is_a = link(terms, graph)
    return terms, is_a, version


if __name__ == "__main__":
    from common import RAW

    t, edges, v = load_hpo(RAW / "hp.json")
    with_lay = sum(1 for x in t.values() if x.lay)
    avg_anc = sum(len(x.anc) for x in t.values()) / len(t)
    print(f"version={v} terms={len(t)} is_a={len(edges)} with_lay={with_lay} avg_anc={avg_anc:.1f}")

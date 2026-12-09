"""Shared constants and helpers for the PhenoTrace pipeline (plan Phase 2). Stdlib only."""
from __future__ import annotations

import hashlib
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
BUILD = ROOT / "data" / "build"
LOCK = ROOT / "pipeline" / "sources.lock.json"

ETL_VERSION = "3.1.0"
EPS = 0.005  # every frequency clamps to [EPS, 1 - EPS] (plan §2.2)
F_MISSING_DEFAULT = 0.5  # plan §2.2 "missing" row; swept on Dev only
ROOT_TERM = "HP:0000001"

ORDINAL = {
    "HP:0040280": 0.995,  # Obligate
    "HP:0040281": 0.895,  # Very frequent
    "HP:0040282": 0.545,  # Frequent
    "HP:0040283": 0.17,  # Occasional
    "HP:0040284": 0.025,  # Very rare
}
EXCLUDED_FREQ = "HP:0040285"  # Excluded (0%)


def clamp(x: float) -> float:
    return min(1.0 - EPS, max(EPS, x))


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_lock() -> dict:
    return json.loads(LOCK.read_text(encoding="utf-8"))["sources"]


def write_jsonl(path: pathlib.Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        for r in rows:
            fh.write(json.dumps(r, sort_keys=True) + "\n")

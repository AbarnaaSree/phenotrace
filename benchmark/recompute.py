"""judge.sh step 7: recompute summary.json's headline metrics from the committed per-case CSV.

python3 -I benchmark/recompute.py  -> exit 0 if every recomputed metric equals summary.json (to 1e-12)
"""
from __future__ import annotations

import csv
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import stats  # noqa: E402

PUB = stats.ROOT / "benchmark/results/public"


def rows_from_csv() -> list[dict]:
    out = []
    with open(PUB / "per_case.csv", encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            num = lambda v: int(v) if v else None  # noqa: E731
            out.append({"paper": r["paper"], "regime": r["regime"], "has_gold_gene": r["has_gold_gene"] == "1",
                        "systems": {s: {k: num(r[f"{s}_{k}"]) for k in ("pess", "opt", "gene_rank")} for s in stats.SYSTEMS}})
    return out


def main() -> int:
    summary = json.loads((PUB / "summary.json").read_text(encoding="utf-8"))
    rows = rows_from_csv()
    bad = 0
    for reg, block in summary["regimes"].items():
        rr = [x for x in rows if x["regime"] == reg]
        for s in stats.SYSTEMS:
            got = stats.metrics(rr, s)
            for k, v in block["systems"][s].items():
                if abs(got[k] - v) > 1e-12:
                    bad += 1
                    print(f"mismatch {reg} {s} {k}: {got[k]} != {v}")
    p = stats.bootstrap_diff([x for x in rows if x["regime"] == "B"], "Ours", "B4")
    if abs(p["point"] - summary["primary"]["point"]) > 1e-12 or p["ci95"] != summary["primary"]["ci95"]:
        bad += 1
        print("mismatch primary contrast")
    print(f"recomputed {len(rows)} rows; {bad} mismatches")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())

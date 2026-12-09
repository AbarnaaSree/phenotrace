"""Write apps/web/src/data/summary.json (the Proof modal) from the committed per-case CSV.

Regime B, Test split (the pre-registered primary regime). Each metric: point estimate and a paper-clustered
bootstrap 95% CI (2,000 resamples, seed 20261209). python3 -I benchmark/export_ui_summary.py
"""
from __future__ import annotations

import json
import pathlib
import random
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import recompute  # noqa: E402
import stats  # noqa: E402

OUT = stats.ROOT / "apps/web/src/data/summary.json"
METRICS = {"r1": lambda r: stats.hit(r, 1), "r5": lambda r: stats.hit(r, 5), "r10": lambda r: stats.hit(r, 10),
           "mrr10": stats.rr10}


def estimate(rows: list[dict], sysname: str, fn) -> dict:
    by_paper: dict[str, list[float]] = {}
    for x in rows:
        by_paper.setdefault(x["paper"], []).append(fn(x["systems"][sysname]["pess"]))
    papers = sorted(by_paper)
    rnd = random.Random(stats.BOOT_SEED)
    boots = []
    for _ in range(stats.BOOT):
        vals = [v for p in (rnd.choice(papers) for _ in papers) for v in by_paper[p]]
        boots.append(sum(vals) / len(vals))
    boots.sort()
    est = sum(v for vs in by_paper.values() for v in vs) / len(rows)
    return {"est": round(est, 6), "lo": round(boots[int(0.025 * stats.BOOT)], 6), "hi": round(boots[int(0.975 * stats.BOOT) - 1], 6)}


def main() -> int:
    summary = json.loads((stats.ROOT / "benchmark/results/public/summary.json").read_text(encoding="utf-8"))
    if summary.get("split") != "test":
        raise SystemExit("summary.json is not the Test split; refusing to publish it as final")
    rows = [x for x in recompute.rows_from_csv() if x["regime"] == "B"]
    systems = [{"id": s, "name": stats.NAMES[s], "n": len(rows), **{k: estimate(rows, s, fn) for k, fn in METRICS.items()}}
               for s in stats.SYSTEMS]
    p = summary["primary"]
    out = {"status": "final", "mode": "A", "split": "test", "regime": "B (synthetic coarsening, pre-registered primary)",
           "n_cases": len(rows), "n_papers": len({x["paper"] for x in rows}), "prereg_tag": "prereg-v1",
           "verdict": f"Pre-registered contrast R@1 PhenoTrace − B4: {100 * p['point']:+.1f} points "
                      f"(95% CI {100 * p['ci95'][0]:+.1f} to {100 * p['ci95'][1]:+.1f}): {p['verdict']}.",
           "systems": systems, "d12_sentence": stats.D12}
    OUT.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(out["systems"][0]), out["verdict"])
    return 0


if __name__ == "__main__":
    sys.exit(main())

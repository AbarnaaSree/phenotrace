"""Offline gate: no http(s) URLs in built apps/web/dist except the allowlist.

Usage: python3 -I scripts/gates/offline_gate.py [--root DIR]
Exit 0 = pass or skipped (no dist), 1 = violation(s).
"""
import argparse
import re
import sys
from pathlib import Path

URL = re.compile(r"https?://[^\s\"'<>)\]\\`]+")
BINARY_EXT = {".wasm", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico",
              ".woff", ".woff2", ".ttf", ".otf", ".eot", ".pdf", ".zip", ".gz", ".br"}


def load_allowlist(path):
    lines = path.read_text(encoding="utf-8").splitlines()
    return [s.strip() for s in lines if s.strip() and not s.lstrip().startswith("#")]


def main():
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=str(here.parents[1]))
    root = Path(ap.parse_args().root).resolve()
    dist = root / "apps" / "web" / "dist"
    if not dist.is_dir():
        print("offline-gate: skipped: no dist")
        return 0
    allow = load_allowlist(here / "offline_allowlist.txt")
    problems = []
    for p in sorted(dist.rglob("*")):
        if not p.is_file() or p.suffix in BINARY_EXT:
            continue
        data = p.read_bytes()
        if b"\0" in data[:8192]:
            continue
        for n, line in enumerate(data.decode("utf-8", errors="replace").splitlines(), 1):
            for m in URL.finditer(line):
                if not any(m.group(0).startswith(a) for a in allow):
                    problems.append(f"{p.relative_to(root)}:{n}: {m.group(0)}")
    if problems:
        print("offline-gate FAILED (URL not in scripts/gates/offline_allowlist.txt):")
        print("\n".join(problems))
        return 1
    print("offline-gate: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())

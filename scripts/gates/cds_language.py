"""Wording gate: banned clinical-decision-support vocabulary in app source and README.

Scans apps/web/src/**, mcp/** (agent-facing tool text), docs/agent/** (the recorded agent run the app replays) and
README.md. The RUO sentences in cds_allowlist.txt are
stripped from a line before matching. Also bans a literal "#1" within 40 chars of
the word "tied" (never rank #1 for a tied disease).

Usage: python3 -I scripts/gates/cds_language.py [--root DIR]
"""
import argparse
import re
import sys
from pathlib import Path

BANNED = re.compile(
    r"diagnos|posterior|patient|differential|probabilit|causal gene|ic-weighted|"
    r"clinical decision support", re.IGNORECASE)
TIED = re.compile(r"\btied\b.{0,40}#1(?!\d)|#1(?!\d).{0,40}\btied\b", re.IGNORECASE)
SKIP_DIRS = {"node_modules", "dist"}
BINARY_EXT = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2",
              ".ttf", ".otf", ".wasm", ".gz", ".pdf"}


def targets(root):
    src = root / "apps" / "web" / "src"
    if src.is_dir():
        for p in sorted(src.rglob("*")):
            if p.is_file() and p.suffix not in BINARY_EXT \
                    and not (set(p.relative_to(src).parts[:-1]) & SKIP_DIRS):
                yield p
    mcp = root / "mcp"
    if mcp.is_dir():
        for p in sorted(mcp.rglob("*")):
            if p.is_file() and p.suffix not in BINARY_EXT:
                yield p
    agent = root / "docs" / "agent"
    if agent.is_dir():
        for p in sorted(agent.rglob("*")):
            if p.is_file() and p.suffix not in BINARY_EXT:
                yield p
    readme = root / "README.md"
    if readme.is_file():
        yield readme


def main():
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=str(here.parents[1]))
    root = Path(ap.parse_args().root).resolve()
    allow = [s.strip() for s in (here / "cds_allowlist.txt").read_text(encoding="utf-8").splitlines()
             if s.strip() and not s.startswith("#")]
    problems = []
    for p in targets(root):
        for n, line in enumerate(p.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            stripped = line
            for a in allow:
                stripped = stripped.replace(a, "")
            m = BANNED.search(stripped)
            if m:
                problems.append(f"{p.relative_to(root)}:{n}: banned term '{m.group(0)}'")
            if TIED.search(line):
                problems.append(f"{p.relative_to(root)}:{n}: '#1' near 'tied'")
    if problems:
        print("cds-language FAILED:")
        print("\n".join(problems))
        return 1
    print("cds-language: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())

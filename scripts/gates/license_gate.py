"""License gate: no OMIM strings in shipped trees; no forbidden upstream files tracked.

Usage: python3 -I scripts/gates/license_gate.py [--root DIR]
Exit 0 = pass, 1 = violation(s) found.
"""
import argparse
import gzip
import re
import subprocess
import sys
from pathlib import Path

OMIM_ID = re.compile(r"OMIM:\d|OMIMPS:")
# "omim" at the start of a word: OMIM, omim.org, OMIMPS. HPO wording that merely contains the letters, such as
# "Hypomimic", "hypomimia" or "parasympathomimetic", is not an OMIM reference.
OMIM_ANY = re.compile(r"\bomim", re.IGNORECASE)
SCAN_DIRS = ("apps", "data/seed", "benchmark/results/public", "benchmark/manifest", "benchmark/fixtures", "mcp", "contracts")
SKIP_DIRS = {"node_modules", "vendor", ".git"}
BINARY_EXT = {".wasm", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico",
              ".woff", ".woff2", ".ttf", ".otf", ".eot", ".pdf", ".zip", ".br"}
FORBIDDEN_NAMES = {"phenotype.hpoa", "phenotype_to_genes.txt", "genes_to_disease.txt"}


def read_text(path):
    data = path.read_bytes()
    if path.suffix == ".gz":
        try:
            data = gzip.decompress(data)
        except (OSError, EOFError) as exc:
            raise RuntimeError(f"{path}: cannot decompress ({exc})") from exc
    elif b"\0" in data[:8192]:
        return None
    return data.decode("utf-8", errors="replace")


def iter_files(base):
    if not base.is_dir():
        return
    for p in sorted(base.rglob("*")):
        if p.is_file() and not (set(p.relative_to(base).parts[:-1]) & SKIP_DIRS):
            yield p


def scan_file(path, root, problems):
    if path.suffix in BINARY_EXT:
        return
    try:
        text = read_text(path)
    except RuntimeError as exc:
        problems.append(str(exc))
        return
    if text is None:
        return
    rel = path.relative_to(root)
    for n, line in enumerate(text.splitlines(), 1):
        if OMIM_ID.search(line) or OMIM_ANY.search(line):
            problems.append(f"{rel}:{n}: OMIM reference")


def tracked_violations(root):
    probe = subprocess.run(["git", "-C", str(root), "rev-parse", "--show-prefix"],
                           capture_output=True, text=True)
    if probe.returncode != 0 or probe.stdout.strip():
        return []  # not a git repo root (e.g. fixture tree): nothing to check
    out = subprocess.run(["git", "-C", str(root), "ls-files", "-z"],
                         capture_output=True, text=True, check=True).stdout
    bad = []
    for name in filter(None, out.split("\0")):
        base = name.rsplit("/", 1)[-1].lower()
        if base in FORBIDDEN_NAMES or base.startswith("mondo") or name.startswith("data/raw/"):
            bad.append(f"{name}:1: forbidden file is tracked by git")
    return bad


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=str(Path(__file__).resolve().parents[2]))
    root = Path(ap.parse_args().root).resolve()
    problems = []
    for d in SCAN_DIRS:
        for f in iter_files(root / d):
            scan_file(f, root, problems)
    problems += tracked_violations(root)
    if problems:
        print("license-gate FAILED:")
        print("\n".join(problems))
        return 1
    print("license-gate: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())

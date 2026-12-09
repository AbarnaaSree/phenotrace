"""Fetch the pinned upstream files into data/raw/ and refuse any mismatch (plan Phase 0 item 3).

Usage: python3 -I pipeline/fetch_data.py [--only NAME ...] [--verify]
Existing files that already match the lock are not downloaded again.
"""
from __future__ import annotations

import argparse
import os
import pathlib
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import RAW, load_lock, sha256_file  # noqa: E402


def verify(path: pathlib.Path, spec: dict) -> str | None:
    """Return None if the file matches the lock, else a reason."""
    if not path.exists():
        return "missing"
    size = path.stat().st_size
    if size != spec["bytes"]:
        return f"size {size} != {spec['bytes']}"
    digest = sha256_file(path)
    if digest != spec["sha256"]:
        return f"sha256 {digest} != {spec['sha256']}"
    return None


def fetch(name: str, spec: dict) -> None:
    dest = RAW / name
    if verify(dest, spec) is None:
        print(f"ok     {name} (cached)")
        return
    tmp = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(spec["url"], headers={"User-Agent": "phenotrace-pipeline"})
    with urllib.request.urlopen(req, timeout=300) as resp, open(tmp, "wb") as out:
        while chunk := resp.read(1 << 20):
            out.write(chunk)
    reason = verify(tmp, spec)
    if reason is not None:
        tmp.unlink(missing_ok=True)
        raise SystemExit(f"REFUSED {name}: {reason} (url {spec['url']})")
    tmp.replace(dest)
    print(f"ok     {name} ({spec['bytes']} bytes, sha256 verified)")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", help="fetch only these lock entries")
    ap.add_argument("--verify", action="store_true", help="check files without downloading")
    args = ap.parse_args()
    RAW.mkdir(parents=True, exist_ok=True)
    lock = load_lock()
    names = args.only or sorted(lock)
    bad = 0
    for name in names:
        if args.verify:
            reason = verify(RAW / name, lock[name])
            print(f"{'ok' if reason is None else 'FAIL':6} {name}{'' if reason is None else ': ' + reason}")
            bad += reason is not None
        else:
            fetch(name, lock[name])
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())

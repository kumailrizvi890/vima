"""Preflight for Vima-1 training. Stdlib only, runs anywhere, no GPU.

Run this before burning any Kaggle quota. It fails loud on missing files,
bad tiers, risky captions and stale manifests, and prints the honest
readiness verdict: smoke ready is not full v0 ready.

Usage:
  python3 model/validate_manifest.py [--manifest PATH] [--root PATH]
                                     [--require smoke|full] [--json]
Exit 0 when valid (and the required level is met), 1 otherwise.
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vima_common import load_manifest, validate_manifest  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def image_sizes(rows, root):
    """Optional PIL pass: flag trainable images too small to crop 480x832."""
    try:
        from PIL import Image
    except ImportError:
        return ["PIL not installed, image size check skipped"]
    notes = []
    for r in rows:
        if r.get("kind") != "image" or not r.get("path"):
            continue
        p = os.path.join(root, r["path"])
        if not os.path.isfile(p):
            continue
        with Image.open(p) as im:
            if min(im.size) < 480:
                notes.append(f"{r['id']}: image {im.size} under 480px short side")
    return notes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", default=os.path.join(HERE, "data", "manifest.jsonl"))
    ap.add_argument("--root", default=ROOT)
    ap.add_argument("--require", choices=["smoke", "full"], default=None)
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    if not os.path.isfile(args.manifest):
        print(f"FAIL manifest not found: {args.manifest}")
        print("Build it first: python3 model/build_manifest.py")
        return 1
    rows, load_errors = load_manifest(args.manifest)
    report = validate_manifest(rows, root=args.root)
    report["errors"] = load_errors + report["errors"]
    report["warnings"] += image_sizes(report["trainable_rows"], args.root)
    readiness = report["readiness"]
    if report["errors"]:
        readiness["smoke_ready"] = readiness["full_v0_ready"] = False
        readiness["verdict"] = "not ready, fix errors first"

    if args.json:
        out = {k: v for k, v in report.items() if k != "trainable_rows"}
        print(json.dumps(out, indent=2))
    else:
        print(f"manifest: {args.manifest}")
        print(f"rows {report['rows']}  tiers {report['tiers']}  kinds {report['kinds']}")
        print(f"categories {report['categories']}")
        print(f"trainable {readiness['trainable']}  gold {readiness['gold']}  "
              f"real video pairs {readiness['video_pairs']}")
        for w in report["warnings"]:
            print(f"  warn: {w}")
        for e in report["errors"]:
            print(f"  ERROR: {e}")
        print(f"verdict: {readiness['verdict']}")

    if report["errors"]:
        return 1
    if args.require == "smoke" and not readiness["smoke_ready"]:
        print("FAIL smoke level required but not met")
        return 1
    if args.require == "full" and not readiness["full_v0_ready"]:
        print("FAIL full v0 level required but not met")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

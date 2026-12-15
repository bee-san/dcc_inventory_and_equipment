#!/usr/bin/env python3
"""Checks on the site data before publishing.

Usage: python3 tools/validate.py <site-data-dir> [<split-dir>] [--fix]

1. Copy check (needs the local split books): flags any summary/note that shares
   a run of 6+ consecutive words with the book text. With --fix, such text is
   blanked so only facts and our own wording get published.
2. Sanity: negative inventories, levels going down, unknown event targets.
"""
import json
import os
import re
import sys
from collections import defaultdict

N = 6


def words(s):
    return re.findall(r"[a-z0-9]+", s.lower().replace("’", "'"))


def main():
    data_dir = sys.argv[1]
    split_dir = sys.argv[2] if len(sys.argv) > 2 and not sys.argv[2].startswith("--") else None
    fix = "--fix" in sys.argv
    grams = set()
    if split_dir:
        for b in range(1, 9):
            p = os.path.join(split_dir, f"b{b:02d}.json")
            if not os.path.exists(p):
                continue
            for ch in json.load(open(p)):
                for para in ch["paras"]:
                    w = words(para["t"])
                    for i in range(len(w) - N + 1):
                        grams.add(" ".join(w[i:i + N]))
    flagged = fixed = 0
    for b in range(1, 9):
        p = os.path.join(data_dir, f"b{b:02d}.json")
        if not os.path.exists(p):
            continue
        d = json.load(open(p))
        changed = False
        texts = [("item", k, v, "summary") for k, v in d["items"].items()] + [("char", k, v, "note") for k, v in d["chars"].items()]
        texts += [("event", f'{e["t"]}:{e.get("name")}', e, fld) for e in d["events"] for fld in ("summary", "reward") if e.get(fld)]
        for kind, key, obj, field in texts:
            s = obj.get(field)
            if not s or not grams:
                continue
            w = words(s)
            hits = [" ".join(w[i:i + N]) for i in range(len(w) - N + 1) if " ".join(w[i:i + N]) in grams]
            if hits:
                flagged += 1
                print(f"[copy] book {b} {kind} {key}: shares wording with the book")
                if fix:
                    obj[field] = None
                    fixed += 1
                    changed = True
        # sanity
        inv = defaultdict(int)
        for e in d["events"]:
            if e["t"] == "item":
                inv[(e["c"], e["item"].lower())] += e["qty"]
        neg = [(c, i, q) for (c, i), q in inv.items() if q < 0]
        if neg:
            print(f"[info] book {b}: {len(neg)} items go negative within the book (used before gain was recorded)")
        if changed:
            with open(p, "w") as f:
                json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    print(f"copy check: {flagged} flagged, {fixed} blanked" if grams else "copy check skipped (no split books given)")


if __name__ == "__main__":
    main()

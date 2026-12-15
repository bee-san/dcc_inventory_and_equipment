#!/usr/bin/env python3
"""Find the chapters where each item is named in the book text.

Usage: python3 tools/mentions.py <split-dir> <site-data-dir>

<split-dir> holds the chapter files from split.py (bNN.json). Item names come
from the site's own bNN.json files (every item that someone got, lost, wore or
opened). Writes <site-data-dir>/mNN.json:

    {"full":  {"knit-beanie": [[62, 1]], ...},    # item key -> [chapter, times named in full]
     "short": {"knit-beanie": [[74, 2], ...]},    # ... named only by its last word ("beanie")
     "word":  {"knit-beanie": "beanie"}}

A short name is an item's head word: the last word, or the word before "of"
("Cloak of Stoutness" -> cloak). It is used only when no other item has the
same head word, it is at least five letters, and it isn't an everyday word
(found in at most 30 chapters across the series). Text already matched by another item's full name ("Beanie
Baby") is not counted again as a short-name mention.

Only chapter numbers and counts are written: no book text leaves this script.
The key is the item's name without any "(...)" note, slugged the same way as
the site's app.js (baseKey).
"""
import glob
import json
import os
import re
import sys


def slug(s):
    s = re.sub(r"[’']", "", s.lower())
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def base_name(name):
    return re.sub(r"\s*\(.*?\)\s*", " ", name).strip()


def base_key(name):
    return slug(base_name(name))


def item_names(data_dir):
    """key -> set of base-name spellings, from every book's events and items."""
    names = {}
    for f in sorted(glob.glob(os.path.join(data_dir, "b[0-9][0-9].json"))):
        d = json.load(open(f))
        found = [it["name"] for it in d["items"].values()]
        for e in d["events"]:
            if e["t"] in ("item", "equip", "unequip"):
                found.append(e["item"])
            elif e["t"] == "box":
                found.append(e["name"])
        for n in found:
            b = base_name(n)
            if b:
                names.setdefault(base_key(n), set()).add(b)
    return names


def pattern(spellings):
    """One regex per item. Names of two or more words match in any case;
    one-word names must match their capitalised spelling, so "Ring" doesn't
    count every "ring" in the prose. Plurals and possessives count."""
    multi, single = [], []
    for s in sorted(spellings, key=len, reverse=True):
        words = s.split()
        if len(s) < 4:
            continue
        body = r"\s+".join(re.escape(w) for w in words)
        (multi if len(words) > 1 else single).append(body)
    parts = []
    tail = r"(?:e?s)?(?:['’]s)?(?![\w-])"
    if multi:
        parts.append(r"(?i:(?<![\w-])(?:%s)%s)" % ("|".join(dict.fromkeys(multi)), tail))
    if single:
        parts.append(r"(?<![\w-])(?:%s)%s" % ("|".join(dict.fromkeys(single)), tail))
    return re.compile("|".join(parts)) if parts else None


def short_words(names):
    """key -> lower-case last word, where that word points at one item only."""
    last = {}
    for k, spellings in names.items():
        words = {re.split(r"\s+of\s+", s, flags=re.I)[0].split()[-1].lower().strip("'’") for s in spellings if len(s.split()) > 1}
        if len(words) == 1:
            last[k] = words.pop()
    count = {}
    for w in last.values():
        count[w] = count.get(w, 0) + 1
    singles = {s.lower() for v in names.values() for s in v if len(s.split()) == 1}
    return {k: w for k, w in last.items() if count[w] == 1 and len(w) >= 5 and w.isalpha() and w not in singles}


def main(split_dir, data_dir):
    names = item_names(data_dir)
    pats = {k: p for k, v in names.items() if (p := pattern(v))}
    words = short_words(names)
    wpats = {k: re.compile(r"(?i)(?<![\w-])%s(?:e?s)?(?:['’]s)?(?![\w-])" % re.escape(w)) for k, w in words.items()}
    books = sorted(glob.glob(os.path.join(split_dir, "b[0-9][0-9].json")))
    total_ch = 0
    hits = {}  # book -> key -> [[ch, n]]
    loose = {}  # book -> key -> [[ch, n]], short-name only
    wspread = {}
    for f in books:
        bn = int(os.path.basename(f)[1:3])
        out, lo = {}, {}
        for chap in json.load(open(f)):
            total_ch += 1
            text = "\n".join(p["t"] for p in chap["paras"])
            spans = []
            for k, p in pats.items():
                ms = list(p.finditer(text))
                if ms:
                    out.setdefault(k, []).append([chap["ch"], len(ms)])
                    spans += [m.span() for m in ms]
            blank = list(text)
            for a, b in spans:
                blank[a:b] = " " * (b - a)
            blank = "".join(blank)
            for k, p in wpats.items():
                n = len(p.findall(blank))
                if n:
                    lo.setdefault(k, []).append([chap["ch"], n])
                    wspread[k] = wspread.get(k, 0) + 1
        hits[bn] = out
        loose[bn] = lo
    everyday = {k for k, n in wspread.items() if n > 30}
    # Names so common they are ordinary words ("Charm", "Key") tell the reader
    # nothing: drop any item named in more than a third of all chapters.
    spread = {}
    for out in hits.values():
        for k, v in out.items():
            spread[k] = spread.get(k, 0) + len(v)
    common = {k for k, n in spread.items() if n > total_ch / 3}
    for bn, out in hits.items():
        out = {k: v for k, v in sorted(out.items()) if k not in common}
        lo = {k: v for k, v in sorted(loose[bn].items()) if k not in everyday}
        doc = {"full": out, "short": lo, "word": {k: words[k] for k in lo}}
        path = os.path.join(data_dir, "m%02d.json" % bn)
        with open(path, "w") as fh:
            json.dump(doc, fh, separators=(",", ":"))
        print(f"book {bn}: {len(out)} items named in full ({sum(len(v) for v in out.values())} chapter hits), {len(lo)} by short name -> {path}")
    print(f"{len(pats)} item names searched; dropped as too common: {', '.join(sorted(common)) or 'none'}")
    print(f"{len(words)} short names searched; dropped as everyday words: {', '.join(words[k] for k in sorted(everyday)) or 'none'}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])

#!/usr/bin/env python3
"""Merge extracted events into the site's per-book data files.

Usage: python3 tools/build_data.py <events-dir> [<more-events-dirs>...] <out-dir>

<events-dir> holds bNN.jsonl (and optional bNN.partK.jsonl) files produced by the
extraction pass. Output: <out-dir>/books.json and <out-dir>/bNN.json.
Each bNN.json is self-contained for that book so the site never needs to load
files past the reader's bookmark.
"""
import glob
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))

BOOKS = [
    ("Dungeon Crawler Carl", 47),
    ("Carl's Doomsday Scenario", 25),
    ("The Dungeon Anarchist's Cookbook", 34),
    ("The Gate of the Feral Gods", 34),
    ("The Butcher's Masquerade", 75),
    ("The Eye of the Bedlam Bride", 72),
    ("This Inevitable Ruin", 87),
    ("A Parade of Horribles", 98),
]

TYPES = {"meet", "level", "race", "class", "title", "stat", "skill", "spell", "item", "equip",
         "unequip", "box", "achievement", "status", "itemdef", "quest", "benefit", "buff", "sponsor",
         "kills", "fans", "gold", "xp"}
STATS = {"STR": "STR", "STRENGTH": "STR", "INT": "INT", "INTELLIGENCE": "INT", "CON": "CON",
         "CONSTITUTION": "CON", "DEX": "DEX", "DEXTERITY": "DEX", "CHA": "CHA", "CHARISMA": "CHA"}
KINDS = {"crawler", "pet", "npc"}


def slug(s):
    s = s.lower().replace("’", "").replace("'", "")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def clean(s, n=80):
    if s is None:
        return None
    s = re.sub(r"\s+", " ", str(s)).strip().strip(".")
    return s[:n] if s else None


def load_aliases():
    path = os.path.join(HERE, "aliases.json")
    raw = json.load(open(path)) if os.path.exists(path) else {}
    out = {}
    for canon, alts in raw.items():
        out[canon.lower()] = canon
        for a in alts:
            out[a.lower()] = canon
    return out


def to_int(v):
    s = str(v).replace(",", "").replace("+", "").strip()
    try:
        return int(s)
    except (TypeError, ValueError):
        try:
            f = float(s)  # e.g. "1.43e18" for fan counts
            return int(f) if f == f and abs(f) != float("inf") else None
        except (TypeError, ValueError):
            return None


def norm_event(e, aliases, maxch):
    t = e.get("type")
    if t not in TYPES:
        return None
    ch = to_int(e.get("ch"))
    if ch is None or not (1 <= ch <= maxch):
        return None
    out = {"ch": ch, "t": t}
    if t == "itemdef":
        name = clean(e.get("item"))
        if not name:
            return None
        out.update(item=name, cat=clean(e.get("cat"), 20) or "other",
                   rarity=clean(e.get("rarity"), 20), summary=clean(e.get("summary"), 160))
        return out
    who = clean(e.get("who"), 60)
    if not who:
        return None
    who = aliases.get(who.lower(), who)
    out["who"] = who
    if t == "meet":
        kind = (e.get("kind") or "").lower()
        out.update(kind=kind if kind in KINDS else "npc", race=clean(e.get("race"), 40),
                   note=clean(e.get("note"), 120))
    elif t == "level":
        lv = to_int(e.get("level"))
        if lv is None:
            return None
        out["level"] = lv
    elif t in ("race", "class", "title", "status"):
        v = clean(e.get("value"), 80)
        if not v:
            return None
        out["value"] = v
    elif t == "stat":
        st = STATS.get(str(e.get("stat", "")).upper().strip())
        if not st:
            return None
        out["stat"] = st
        if e.get("value") is not None and to_int(e.get("value")) is not None:
            out["value"] = to_int(e.get("value"))
        elif to_int(e.get("delta")) is not None:
            out["delta"] = to_int(e.get("delta"))
        else:
            return None
    elif t in ("skill", "spell"):
        name = clean(e.get("name"), 60)
        if not name:
            return None
        out.update(name=name, level=to_int(e.get("level")))
    elif t == "item":
        name = clean(e.get("item"), 80)
        q = to_int(e.get("qty"))
        if q is None and e.get("qty") is None:
            # The book names the item but not how many: count one, so it shows up.
            how = str(e.get("how") or "").lower()
            q = -1 if how in ("used", "lost", "gave", "sold", "destroyed") else 1
        if not name or q is None or q == 0:
            return None
        out.update(item=name, qty=q, how=clean(e.get("how"), 20))
        for k in ("from", "to"):
            if e.get(k):
                out[k] = aliases.get(str(e[k]).lower(), clean(e[k], 60))
    elif t in ("equip", "unequip"):
        name = clean(e.get("item"), 80)
        if not name:
            return None
        out.update(item=name, slot=(clean(e.get("slot"), 20) or "other").lower())
    elif t == "box":
        name = clean(e.get("name"), 80)
        if not name:
            return None
        out.update(name=name, opened=bool(e.get("opened")))
    elif t == "achievement":
        name = clean(e.get("name"), 100)
        if not name:
            return None
        out["name"] = name
    elif t in ("quest", "benefit", "buff"):
        name = clean(e.get("name"), 100)
        if not name:
            return None
        out["name"] = name
        if t == "quest":
            st = (clean(e.get("status"), 20) or "started").lower()
            out.update(status=st if st in ("started", "completed", "failed") else "started", reward=clean(e.get("reward"), 120))
        else:
            out["summary"] = clean(e.get("summary"), 160)
            if t == "benefit":
                out["source"] = clean(e.get("source"), 20)
    elif t == "sponsor":
        v = clean(e.get("value"), 80)
        if not v:
            return None
        out["value"] = v
    elif t in ("kills", "fans", "gold", "xp"):
        v = to_int(e.get("value"))
        if v is None:
            return None
        out["value"] = v
        if t == "fans":
            out["kind"] = (clean(e.get("kind"), 20) or "followers").lower()
    return out


def main():
    srcs, out = sys.argv[1:-1], sys.argv[-1]
    os.makedirs(out, exist_ok=True)
    aliases = load_aliases()
    books_meta = []
    totals = {"ok": 0, "bad": 0}
    for b, (title, maxch) in enumerate(BOOKS, 1):
        files = sorted(f for src in srcs for f in glob.glob(os.path.join(src, f"b{b:02d}*.jsonl")))
        events, bad, retracts = [], 0, []
        for f in files:
            for line in open(f, encoding="utf-8"):
                line = line.strip().rstrip(",")
                if not line or not line.startswith("{"):
                    continue
                try:
                    raw = json.loads(line)
                    if raw.get("type") == "retract" and isinstance(raw.get("of"), dict):
                        r = norm_event(raw["of"], aliases, maxch)
                        if r:
                            retracts.append(json.dumps(r, sort_keys=True))
                        continue
                    e = norm_event(raw, aliases, maxch)
                except (json.JSONDecodeError, AttributeError, TypeError):
                    e = None
                if e is None:
                    bad += 1
                else:
                    events.append(e)
        for r in retracts:  # drop the first matching event for each correction
            for i, e in enumerate(events):
                if json.dumps(e, sort_keys=True) == r:
                    del events[i]
                    break
        # stable order by chapter, keeping extraction order inside a chapter
        events = [e for _, e in sorted(enumerate(events), key=lambda p: (p[1]["ch"], p[0]))]
        chars, items, evs = {}, {}, []
        seen = set()
        for e in events:
            if e["t"] == "itemdef":
                k = slug(e["item"])
                if k not in items:
                    items[k] = {"name": e["item"], "cat": e["cat"], "rarity": e["rarity"],
                                "summary": e["summary"], "ch": e["ch"]}
                continue
            cid = slug(e["who"])
            c = chars.setdefault(cid, {"name": e["who"], "kind": None, "race": None, "note": None, "ch": e["ch"]})
            if e["t"] == "meet":
                c["kind"] = c["kind"] or e["kind"]
                c["race"] = c["race"] or e["race"]
                c["note"] = c["note"] or e["note"]
                continue
            e = dict(e)
            del e["who"]
            e["c"] = cid
            key = json.dumps(e, sort_keys=True)
            if key in seen and e["t"] in ("achievement", "skill", "spell", "level", "race", "class", "box", "stat",
                                          "quest", "benefit", "buff", "sponsor", "kills", "fans", "gold", "xp", "title"):
                continue  # exact repeats of idempotent facts
            seen.add(key)
            evs.append(e)
        for c in chars.values():
            c["kind"] = c["kind"] or "npc"
        data = {"book": b, "title": title, "chapters": maxch, "chars": chars, "items": items, "events": evs}
        with open(os.path.join(out, f"b{b:02d}.json"), "w") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        books_meta.append({"n": b, "title": title, "chapters": maxch, "ready": bool(files)})
        totals["ok"] += len(evs)
        totals["bad"] += bad
        print(f"book {b}: {len(files)} files, {len(evs)} events, {len(chars)} characters, {len(items)} items, {bad} dropped")
    # One kind per character across the series: crawler > pet > npc.
    rank = {"npc": 0, "pet": 1, "crawler": 2}
    best = {}
    paths = [os.path.join(out, f"b{b:02d}.json") for b in range(1, len(BOOKS) + 1)]
    datas = [json.load(open(p)) for p in paths]
    for d in datas:
        for cid, c in d["chars"].items():
            if rank[c["kind"]] > rank[best.get(cid, "npc")]:
                best[cid] = c["kind"]
    for p, d in zip(paths, datas):
        for cid, c in d["chars"].items():
            c["kind"] = best.get(cid, c["kind"])
        with open(p, "w") as f:
            json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(out, "books.json"), "w") as f:
        json.dump(books_meta, f, ensure_ascii=False, indent=1)
    print("total", totals)


if __name__ == "__main__":
    main()

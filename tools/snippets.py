#!/usr/bin/env python3
"""Cut each split book down to the passages an extractor needs to read.

Usage: python3 tools/snippets.py <split-dir> <out-dir>
       python3 tools/snippets.py --deep <split-dir> <out-dir>
       python3 tools/snippets.py --third <split-dir> <out-dir> <site-data-dir>

Keeps every system notice (bold blocks) and only the prose sentences that
mention skills, levels, gear, inventory, achievements, deaths and the like.
Writes <out-dir>/bNN.txt with "## Ch N" markers. Contains book text: keep it
out of git (work/ is ignored).
"""
import glob
import json
import os
import re
import sys

KEY = re.compile(
    r"\b(skill|spell|level \d|level up|leveled|levelled|inventory|equipped|equip|unequip|"
    r"looted|loot|box|handed|gave|potion|scroll|achievement|race|class|joined the party|"
    r"party|died|is dead|was dead|killed|pet|bought|sold|crafted|built|stat|strength|"
    r"constitution|dexterity|intelligence|charisma|gold)\b",
    re.I,
)
CHAT = re.compile(r"^[A-Z][\w’' .-]{1,30}:\s")
SENT = re.compile(r"(?<=[.!?…”])\s+")


DEEP = re.compile(
    r"\b(skill|spell|level|inventory|equip\w*|loot\w*|box|handed|gave|give|potion|scroll|achievement|"
    r"race|class|party|died|dead|killed|kills?|pet|bought|sold|buy|crafted|built|stat|strength|"
    r"constitution|dexterity|intelligence|charisma|gold|quest|benefit|buff|debuff|sponsor|upgrade|"
    r"followers|fans|views|XP|experience|ring|armou?r|weapon|wand|staff|sword|dagger|bomb|dynamite|"
    r"explosive|grenade|jacket|shirt|boots|cloak|helmet|crown|tiara|collar|necklace|amulet|gauntlet|"
    r"glove|belt|mask|hat|vest|tome|book|recipe|blueprint|map|key|coin|token|card|pass|ticket|"
    r"table|bag|satchel|jug|bottle|trap|device|item|items|pocket|picked up|grabbed|stole|stolen|"
    r"tossed|threw|used|drank|ate|wore|wearing|put on|took off|cast)\b",
    re.I,
)


def deep_main(src, out):
    """Wider cut for a second pass: every notice, and each matching prose
    sentence together with the sentence before it for context."""
    os.makedirs(out, exist_ok=True)
    for b in range(1, 9):
        path = os.path.join(src, f"b{b:02d}.json")
        if not os.path.exists(path):
            continue
        lines = []
        for ch in json.load(open(path)):
            lines.append(f"\n## Ch {ch['ch']}")
            for p in ch["paras"]:
                t = p["t"].replace("\n", " / ")
                if p.get("head"):
                    lines.append(f"[h] {t}")
                elif p["sys"]:
                    lines.append(f"[s] {t}")
                else:
                    sents = SENT.split(t)
                    keep = sorted({j for i, s in enumerate(sents) if DEEP.search(s) for j in (i - 1, i) if j >= 0})
                    if keep:
                        lines.append("[p] " + " … ".join(sents[j] for j in keep))
        text = "\n".join(lines)
        with open(os.path.join(out, f"b{b:02d}.txt"), "w") as f:
            f.write(text)
        print(f"book {b}: {len(text.split())} words")


WEAR = (r"wearing|wore|beanie|scarf|hat|cap|pants|shorts|boxers|coat|glasses|goggles|sandals|shoes|socks|kilt|"
        r"robe|jersey|hoodie|onesie|bandana|bracelet|anklet|earring|piercing|tattoo|patch|charm|talisman|badge|pin|"
        r"medal|trophy|chip|vial|flask|tonic|elixir|salve|ointment|meat|biscuit|treat|jerky|sandwich|beer|whiskey|"
        r"bourbon|cigar|cigarette|lighter|rope|chain|leash|crate|cart|wagon|vehicle|bike|motorcycle|tank|cannon|gun|"
        r"pistol|rifle|shotgun|launcher|rocket|missile|bow|arrow|bolt|crossbow|spear|trident|axe|hammer|mace|club|"
        r"bat|whip|lasso|shield|buckler|kneepad|helm")
STOP = set("the a an i you he she it we they this that what but and or so if then when there here my your his her "
           "our their no yes oh okay ok well just not now one two three crawler crawlers level floor dungeon system "
           "god gods ai mr mrs ms dr earth world boss quest message achievement nothing".split())


def third_main(src, out, data):
    """Third cut: prose sentences the deep cut skipped that name a known item
    or a piece of gear, and sentences naming people missing from the roster.
    Also writes bNN.existing.jsonl (what the site already has) for the reader."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import mentions

    names = mentions.item_names(data)
    terms = {s.lower() for v in names.values() for s in v if len(s) >= 5} | set(mentions.short_words(names).values())
    alt = "|".join(sorted((re.escape(t) for t in terms), key=len, reverse=True))
    item_re = re.compile(r"\b(?:%s|%s)s?\b" % (alt, WEAR), re.I)
    known = set()
    for f in glob.glob(os.path.join(data, "b[0-9][0-9].json")):
        for m in json.load(open(f))["chars"].values():
            known |= {w.lower() for w in re.findall(r"[A-Z][\w’'-]+", m["name"])}
    os.makedirs(out, exist_ok=True)
    for b in range(1, 9):
        path = os.path.join(src, f"b{b:02d}.json")
        if not os.path.exists(path):
            continue
        chapters = json.load(open(path))
        # People named mid-sentence at least 3 times in this book but not on the roster.
        count = {}
        for ch in chapters:
            for p in ch["paras"]:
                for m in re.finditer(r"(?<=[a-z,;] )([A-Z][a-z’'-]{2,}(?: [A-Z][a-z’'-]{2,})?)", p["t"]):
                    n = re.sub(r"[’']s$", "", m.group(1))
                    w = n.split()[0].lower()
                    if w not in STOP and w not in known and not re.search(r"[’']", n.split()[0][-2:]):
                        count[n] = count.get(n, 0) + 1
        cands = sorted((n for n, c in count.items() if c >= 3), key=lambda n: -count[n])
        cand_re = re.compile(r"\b(?:%s)\b" % "|".join(re.escape(n) for n in cands)) if cands else None
        seen = {}
        lines = ["# Names mentioned 3+ times in this book that are not on the roster (check each; add the named characters):",
                 "# " + ", ".join(f"{n} ({count[n]})" for n in cands[:150])]
        for ch in chapters:
            lines.append(f"\n## Ch {ch['ch']}")
            for p in ch["paras"]:
                if p["sys"] or p.get("head"):
                    continue
                sents = SENT.split(p["t"].replace("\n", " / "))
                keep = set()
                for i, s_ in enumerate(sents):
                    hit = not DEEP.search(s_) and item_re.search(s_)
                    if cand_re:
                        for m in cand_re.finditer(s_):
                            if seen.get(m.group(0), 0) < 4:
                                seen[m.group(0)] = seen.get(m.group(0), 0) + 1
                                hit = True
                    if hit:
                        keep |= {j for j in (i - 1, i) if j >= 0}
                if keep:
                    lines.append("[p] " + " … ".join(sents[j] for j in sorted(keep)))
        text = "\n".join(lines)
        with open(os.path.join(out, f"b{b:02d}.txt"), "w") as f:
            f.write(text)
        d = json.load(open(os.path.join(data, f"b{b:02d}.json")))
        with open(os.path.join(out, f"b{b:02d}.existing.jsonl"), "w") as f:
            for e in d["events"]:
                e = dict(e)
                who = d["chars"].get(e.pop("c"), {}).get("name", "?")
                f.write(json.dumps({"ch": e.pop("ch"), "who": who, "type": e.pop("t"), **e}, ensure_ascii=False) + "\n")
        print(f"book {b}: {len(text)} chars, {len(cands)} unknown names")


def main():
    if "--third" in sys.argv:
        sys.argv.remove("--third")
        return third_main(sys.argv[1], sys.argv[2], sys.argv[3])
    if "--deep" in sys.argv:
        sys.argv.remove("--deep")
        return deep_main(sys.argv[1], sys.argv[2])
    src, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    for b in range(1, 9):
        path = os.path.join(src, f"b{b:02d}.json")
        if not os.path.exists(path):
            continue
        chapters = json.load(open(path))
        lines = []
        for ch in chapters:
            lines.append(f"\n## Ch {ch['ch']}")
            for p in ch["paras"]:
                t = p["t"].replace("\n", " / ")
                if p.get("head"):
                    lines.append(f"[h] {t}")
                elif p["sys"]:
                    if CHAT.match(t) and not KEY.search(t):
                        continue  # party chat banter with nothing to track
                    lines.append(f"[s] {t}")
                else:
                    keep = [s for s in SENT.split(t) if KEY.search(s)]
                    if keep:
                        lines.append("[p] " + " … ".join(keep))
        text = "\n".join(lines)
        with open(os.path.join(out, f"b{b:02d}.txt"), "w") as f:
            f.write(text)
        print(f"book {b}: {len(text.split())} words")


if __name__ == "__main__":
    main()

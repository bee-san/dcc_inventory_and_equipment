#!/usr/bin/env python3
"""Cut each split book down to the passages an extractor needs to read.

Usage: python3 tools/snippets.py <split-dir> <out-dir>

Keeps every system notice (bold blocks) and only the prose sentences that
mention skills, levels, gear, inventory, achievements, deaths and the like.
Writes <out-dir>/bNN.txt with "## Ch N" markers. Contains book text: keep it
out of git (work/ is ignored).
"""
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


def main():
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

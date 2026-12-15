#!/usr/bin/env python3
"""Split the series EPUBs into chapters of paragraphs.

Usage: python3 tools/split.py <dir-with-epubs> <out-dir>

Writes <out-dir>/bNN.json: [{"ch": int, "title": str, "paras": [{"t": text, "sys": bool}]}]
The output holds book text, so <out-dir> must stay out of git (work/ is ignored).
"""
import glob
import html
import json
import os
import re
import sys
import zipfile
from html.parser import HTMLParser

BACK_MATTER = re.compile(
    r"also by|patreon|facebook|one more|acknowledg|about the author|mailing list|"
    r"copyright|dedication|contents|title page|join the",
    re.I,
)
BOLD_DECL = re.compile(r"font-weight\s*:\s*(bold|[6-9]00)", re.I)


def bold_classes(css):
    out = set()
    for sel, body in re.findall(r"([^{}]+)\{([^}]*)\}", css):
        if BOLD_DECL.search(body):
            for cls in re.findall(r"\.([\w-]+)", sel):
                out.add(cls)
    return out


class Para(HTMLParser):
    """Collect block-level text; track how much of each block is bold."""

    BLOCKS = {"p", "div", "h1", "h2", "h3", "h4", "li", "blockquote", "td"}

    def __init__(self, bold):
        super().__init__(convert_charrefs=True)
        self.bold = bold
        self.stack = []  # (tag, is_bold)
        self.blocks = []  # (kind, text, bold_chars, heading)
        self.cur = None

    def _in_bold(self):
        return any(b for _, b in self.stack)

    def _flush(self):
        if self.cur and self.cur["t"].strip():
            self.blocks.append(self.cur)
        self.cur = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        classes = set((a.get("class") or "").split())
        is_bold = tag in ("b", "strong") or bool(classes & self.bold)
        if tag in self.BLOCKS:
            self._flush()
            self.cur = {"t": "", "b": 0, "h": tag in ("h1", "h2", "h3", "h4")}
        if tag == "br" and self.cur is not None:
            self.cur["t"] += "\n"
        if tag not in ("br", "img", "hr", "meta", "link"):
            self.stack.append((tag, is_bold))

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break
        if tag in self.BLOCKS:
            self._flush()

    def handle_data(self, data):
        if self.cur is None:
            self.cur = {"t": "", "b": 0, "h": False}
        self.cur["t"] += data
        if self._in_bold():
            self.cur["b"] += len(data.strip())


def spine(z):
    opf_path = next(n for n in z.namelist() if n.endswith(".opf"))
    opf = z.read(opf_path).decode("utf-8", "ignore")
    base = os.path.dirname(opf_path)
    items = {m.group(1): m.group(2) for m in re.finditer(r'<item\b[^>]*?id="([^"]+)"[^>]*?href="([^"]+)"', opf)}
    for m in re.finditer(r'<item\b[^>]*?href="([^"]+)"[^>]*?id="([^"]+)"', opf):
        items.setdefault(m.group(2), m.group(1))
    order = re.findall(r'<itemref\b[^>]*idref="([^"]+)"', opf)
    return [os.path.normpath(os.path.join(base, html.unescape(items[i]))).replace("\\", "/") for i in order if i in items]


def chapter_number(text):
    t = re.sub(r"[\[\]\s]", "", text)
    t = re.sub(r"^chapter", "", t, flags=re.I)
    return int(t) if re.fullmatch(r"\d{1,3}", t) else None


def split_book(path):
    z = zipfile.ZipFile(path)
    css = "".join(z.read(n).decode("utf-8", "ignore") for n in z.namelist() if n.endswith(".css"))
    bold = bold_classes(css)
    chapters = []
    cur = None
    stopped = False
    for name in spine(z):
        if stopped or name not in z.namelist():
            continue
        p = Para(bold)
        p.feed(z.read(name).decode("utf-8", "ignore"))
        p._flush()
        for blk in p.blocks:
            text = re.sub(r"[ \t ]+", " ", blk["t"]).strip()
            if not text:
                continue
            if blk["h"]:
                n = chapter_number(text)
                if n is not None:
                    cur = {"ch": n, "title": "", "paras": []}
                    chapters.append(cur)
                    continue
                if cur is not None and BACK_MATTER.search(text):
                    stopped = True
                    break
                if cur is None:
                    continue  # front matter / prologue heading before chapter 1
                cur["paras"].append({"t": text, "sys": True, "head": True})
                continue
            if cur is None:
                continue
            plain = len(re.sub(r"\s", "", text))
            cur["paras"].append({"t": text, "sys": plain > 0 and blk["b"] >= 0.8 * plain})
    return chapters


def main():
    src, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    for path in sorted(glob.glob(os.path.join(src, "*.epub"))):
        m = re.match(r"(\d+)", os.path.basename(path))
        b = int(m.group(1))
        chs = split_book(path)
        with open(os.path.join(out, f"b{b:02d}.json"), "w") as f:
            json.dump(chs, f, ensure_ascii=False)
        nums = [c["ch"] for c in chs]
        sysn = sum(p["sys"] for c in chs for p in c["paras"])
        print(f"book {b}: {len(chs)} chapters ({nums[:1]}..{nums[-1:]}), {sysn} system paragraphs")


if __name__ == "__main__":
    main()

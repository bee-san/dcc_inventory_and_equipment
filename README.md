# CrawlDex

A spoiler-safe fan tracker for the *Dungeon Crawler Carl* books. Pick a book and (optionally) a chapter, and see every named crawler, pet and NPC met by that point. Each one has a character sheet: level, race, class, stats, equipped gear, skills, spells, achievements and a searchable inventory, all as they stood at your bookmark.

Every item has its own page: who has owned it, who holds or wears it now, each time it changed hands, and the chapters whose text names it (chapter numbers only). A "Full sheet" tab adds up the stat and skill bonuses that worn items state ("+2 DEX", "+3% all stats", "+3 Powerful Strike") and shows an estimated total next to the stats the books give.

Sheets also track quests, class/race benefits, buffs, sponsors, kill counts, fan numbers and gold balances where the books state them. (The books almost never give XP figures; progress is shown through levels.)

Unofficial and non-commercial. *Dungeon Crawler Carl* is by Matt Dinniman. The site holds facts only: names, numbers and chapter references, plus short summaries in our own words. No book text is stored in this repository.

## How it works

```
EPUBs (local only, git-ignored)
  → tools/split.py      split each book into chapters; mark system notices (bold blocks)
  → tools/snippets.py   keep notices + sentences about skills, levels, gear, loot…
  → extraction pass     an LLM reads the snippets and writes facts as JSON Lines events
  → deeper pass         snippets.py --deep (wider cut) + a second read that adds missed facts and corrections
  → third pass          snippets.py --third: prose the first two cuts skipped that names an item or gear,
                        plus names not yet on the roster; read for missed facts and corrections
  → tools/build_data.py normalise names (tools/aliases.json), merge → site/data/bNN.json
  → tools/validate.py   blank any summary sharing 6+ consecutive words with the books
  → tools/mentions.py   find the chapters that name each item → site/data/mNN.json (chapter numbers and counts only)
  → site/               static HTML/CSS/JS, deployed by .github/workflows/pages.yml
```

Every change is an event (`item`, `equip`, `skill`, `level`, `achievement`, …) dated by book and chapter. The page loads only the book files up to your bookmark and folds the events into each character's state, so later books are never downloaded.

URLs carry the bookmark: `#/b3/c12`, `#/b3/c12/carl`, `#/b8/end/princess-donut?tab=inventory`, `#/b5/end/item/knit-beanie`, `#/b8/end/items`.

## Regenerating the data

You need your own copies of the EPUBs (files named `01 - ….epub` … `08 - ….epub`).

```bash
python3 tools/split.py path/to/epubs work/
python3 tools/snippets.py work/ work/snippets
# run the extraction pass over work/snippets/bNN.txt → work/events/bNN.jsonl
python3 tools/snippets.py --deep work/ work/deep
# second pass over work/deep → work/events2/*.jsonl (new facts + {"type":"retract"} corrections)
# third pass over work/third → work/events3/*.jsonl
python3 tools/snippets.py --third work work/third site/data
python3 tools/build_data.py work/events work/events2 work/events3 tools/corrections site/data
python3 tools/validate.py site/data work/ --fix
python3 tools/mentions.py work site/data
```

## Running locally

```bash
python3 -m http.server -d site 8000
```

## Accuracy

The facts were extracted automatically from the books and spot-checked, not reviewed line by line. Expect gaps (especially for minor characters and off-page loot) and some misattributed items. Fix them in `work/events` and rebuild, or open an issue.

## Social cards

`site/assets/og.png` (1200×630) is the link preview for Twitter/X, Discord, Slack, iMessage and Facebook. To change it, edit `tools/og/card.html` and run `node tools/og/render.js` (needs Playwright), which also writes the app icons.

## Hosting

The deploy workflow publishes `site/` to GitHub Pages. In **Settings → Pages**, set **Source** to **GitHub Actions**. With "Deploy from a branch" the root `index.html` redirects to `site/`, so the site still opens either way.

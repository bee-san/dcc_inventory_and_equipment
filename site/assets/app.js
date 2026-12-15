// Crawler Codex — spoiler-safe character tracker. No framework, no build step.
// Data: data/books.json + data/bNN.json (one self-contained file per book).
// The page only fetches book files up to the reader's bookmark.

const app = document.getElementById('app');
const pill = document.getElementById('bookmark-pill');
const cache = new Map();
let BOOKS = [];
const ui = { kind: 'All', q: '', sort: 'debut', showGone: true, limit: 60, iq: '', icat: 'All', ishowGone: false, sel: null, isort: { k: 'default', dir: 1 }, itsort: { k: 'owners', dir: -1 } };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = (s) => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const at = (p) => (p ? `B${p.b} · Ch ${p.ch}` : '—');
// One item across spellings: "Knit Beanie (+3% all stats)" and "Knit Beanie" share the key knit-beanie.
const baseName = (n) => String(n).replace(/\s*\(.*?\)\s*/g, ' ').trim() || String(n);
const baseKey = (n) => slug(baseName(n));
const pAfter = (a, b) => a.b - b.b || a.ch - b.ch;
const PALETTE = ['#F5B83D', '#E58FB5', '#6FC3DF', '#8FD18B', '#C79BF2', '#F29A6B', '#7FB3F5', '#E0D27A', '#9FD9F2', '#B9A58A', '#9BC48A', '#F2A0A0'];
const colorFor = (id) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; };
const initials = (n) => n.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
const RARITY = { common: 'var(--common)', uncommon: 'var(--uncommon)', rare: 'var(--rare)', epic: 'var(--epic)', legendary: 'var(--legendary)', unique: 'var(--unique)', celestial: 'var(--celestial)' };
const STAT_KEYS = ['STR', 'INT', 'CON', 'DEX', 'CHA'];
const SLOT_ORDER = ['head', 'neck', 'chest', 'back', 'hands', 'waist', 'legs', 'feet', 'ring', 'toe', 'weapon', 'offhand', 'other'];
const KIND_COLORS = { quest: '#8FD18B', benefit: '#9FD9F2', buff: '#F29A6B', sponsor: '#E0D27A', kills: '#F29A6B', fans: '#E58FB5', gold: '#F5B83D', xp: '#F5B83D', level: '#F5B83D', skill: '#F5B83D', spell: '#C79BF2', item: '#7FB3F5', equip: '#8FD18B', unequip: '#8FD18B', box: '#C79BF2', achievement: '#E0D27A', status: '#F29A6B', stat: '#9FD9F2', race: '#E58FB5', class: '#E58FB5', title: '#E58FB5' };

function guessCat(name) {
  const n = name.toLowerCase();
  if (/\bbox\b/.test(n)) return 'loot box';
  if (/potion|elixir|tonic|draught/.test(n)) return 'potion';
  if (/scroll/.test(n)) return 'scroll';
  if (/gold|coin/.test(n)) return 'currency';
  if (/dynamite|bomb|grenade|explosive|stick of|smoke curtain|mine\b/.test(n)) return 'explosive';
  if (/ring|necklace|amulet|anklet|tiara|crown|bracelet|earring/.test(n)) return 'jewelry';
  if (/sword|dagger|axe|knife|spear|bow|gun|club|hammer|mace|staff|wand|gauntlet/.test(n)) return 'weapon';
  if (/armor|armour|jacket|helmet|boots|shirt|pants|cloak|vest|gloves|shorts|robe|hat|mask|belt/.test(n)) return 'wearable';
  if (/key\b/.test(n)) return 'key';
  if (/book|tome|manual|recipe|blueprint|map/.test(n)) return 'book';
  if (/food|ration|meat|treat|snack|jerky|bread|sandwich|beer|whiskey|wine/.test(n)) return 'food';
  return 'other';
}

// Stat and skill bonuses as an item's name or summary states them:
// "+2 DEX", "+3% all stats", "adding 3% to all stats", "Raises Dexterity by 2", "+3 Powerful Strike".
const STAT_WORD = { str: 'STR', strength: 'STR', int: 'INT', intelligence: 'INT', con: 'CON', constitution: 'CON', dex: 'DEX', dexterity: 'DEX', cha: 'CHA', charisma: 'CHA' };
const STATS_RE = '(all stats|(?:STR|INT|CON|DEX|CHA|strength|intelligence|constitution|dexterity|charisma)(?:\\s*(?:/|,|and)\\s*(?:STR|INT|CON|DEX|CHA|strength|intelligence|constitution|dexterity|charisma)\\b)*)';
const statList = (s) => (/all stats/i.test(s) ? STAT_KEYS : s.split(/\s*(?:\/|,|and)\s*/i).map((w) => STAT_WORD[w.toLowerCase()]).filter(Boolean));
function parseBonuses(text) {
  const out = { stat: [], skill: [] };
  if (!text) return out;
  const t = text.replace(/[–−]/g, '-');
  const take = (re, fn) => { for (const m of t.matchAll(re)) fn(m); };
  take(new RegExp(`(?:([+-])|\\b(?:adding|adds|raises|raising|gives|giving|grants|granting|boosts|increases)\\s+)(\\d+(?:\\.\\d+)?)\\s*(%)?\\s*(?:to\\s+)?${STATS_RE}\\b`, 'gi'), (m) => {
    for (const s of statList(m[4])) out.stat.push({ s, v: (m[1] === '-' ? -1 : 1) * +m[2], pct: !!m[3] });
  });
  take(new RegExp(`\\b(?:raises|raising|increases|boosts)\\s+${STATS_RE}\\s+(?:by\\s+)?(\\d+(?:\\.\\d+)?)\\s*(%)?`, 'gi'), (m) => {
    for (const s of statList(m[1])) out.stat.push({ s, v: +m[2], pct: !!m[3] });
  });
  take(new RegExp(`\\bof\\s+${STATS_RE}\\s*\\+(\\d+)`, 'gi'), (m) => { for (const s of statList(m[1])) out.stat.push({ s, v: +m[2], pct: false }); });
  take(/\+(\d+)\s+(?:to\s+)?([A-Z][\w'’-]*(?:\s+(?:[A-Z][\w'’-]*|on|in|of|the|your|Your|a))*)/g, (m) => {
    const name = m[2].replace(/\s+(?:on|in|of|the|your|Your|a)$/, '');
    if (!STAT_WORD[name.toLowerCase()] && !/^(STR|INT|CON|DEX|CHA)\b/.test(name)) out.skill.push({ s: name, v: +m[1] });
  });
  return out;
}

const mcache = new Map();
function loadMentions(n) {
  if (!mcache.has(n)) mcache.set(n, fetch(`data/m${String(n).padStart(2, '0')}.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
  return mcache.get(n);
}

async function loadBook(n) {
  if (!cache.has(n)) cache.set(n, fetch(`data/b${String(n).padStart(2, '0')}.json`).then((r) => { if (!r.ok) throw new Error(`book ${n}: ${r.status}`); return r.json(); }));
  return cache.get(n);
}

// Route: #/b3/c12/carl?tab=inventory   ·   #/b3/end   ·   #/b5/end/item/knit-beanie   ·   #/b5/end/items   ·   #/
function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const r = { book: null, ch: null, char: null, item: null, items: false, tab: new URLSearchParams(qs || '').get('tab') || 'overview' };
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p === 'item' && parts[i + 1]) r.item = decodeURIComponent(parts[++i]);
    else if (p === 'items') r.items = true;
    else if (/^b\d+$/.test(p)) r.book = +p.slice(1);
    else if (/^c\d+$/.test(p)) r.ch = +p.slice(1);
    else if (p === 'end') r.ch = null;
    else r.char = decodeURIComponent(p);
  }
  return r;
}
const ihref = (book, ch, key) => `#/b${book}/${ch ? 'c' + ch : 'end'}/${key ? 'item/' + encodeURIComponent(key) : 'items'}`;
const href = (book, ch, char, tab) => `#/b${book}/${ch ? 'c' + ch : 'end'}${char ? '/' + encodeURIComponent(char) : ''}${tab && tab !== 'overview' ? '?tab=' + tab : ''}`;

// Fold every event up to the bookmark into per-character state.
function fold(datas, book, ch) {
  const chars = new Map();
  const catalog = new Map();
  const items = new Map(); // baseKey -> every owner and change, across characters
  const track = (name, c, e, p) => {
    const k = baseKey(name);
    if (!items.has(k)) items.set(k, { key: k, name: baseName(name), names: new Set(), first: p, ev: [] });
    const it = items.get(k);
    it.names.add(name);
    it.ev.push({ ...e, p, c: c.id });
  };
  const visible = (b, c) => b < book || (b === book && (ch == null || c <= ch));
  const ensure = (id, name, b, c) => {
    if (!chars.has(id)) chars.set(id, { id, name, kind: 'npc', race: null, cls: null, note: null, titles: [], level: null, stats: {}, statDelta: {}, skills: new Map(), spells: new Map(), inv: new Map(), equip: {}, boxes: [], ach: [], quests: new Map(), benefits: new Map(), buffs: [], sponsors: [], kills: null, fans: {}, gold: null, xp: null, status: null, dead: null, first: { b, ch: c }, log: [], firstBook: b });
    return chars.get(id);
  };
  for (const d of datas) {
    const b = d.book;
    for (const [id, m] of Object.entries(d.chars)) {
      if (!visible(b, m.ch)) continue;
      const c = ensure(id, m.name, b, m.ch);
      if (m.kind && (c.kind === 'npc' || !c.kind)) c.kind = m.kind;
      c.race = c.race || m.race; c.note = c.note || m.note;
    }
    for (const [id, it] of Object.entries(d.items)) if (visible(b, it.ch) && !catalog.has(id)) catalog.set(id, { ...it, first: { b, ch: it.ch } });
    for (const e of d.events) {
      if (!visible(b, e.ch)) continue;
      const meta = d.chars[e.c];
      const c = ensure(e.c, meta ? meta.name : e.c, b, e.ch);
      const p = { b, ch: e.ch };
      c.log.push({ ...e, b });
      switch (e.t) {
        case 'level': c.level = e.level; break;
        case 'race': c.race = e.value; break;
        case 'class': c.cls = e.value; break;
        case 'title': if (!c.titles.includes(e.value)) c.titles.push(e.value); break;
        case 'stat':
          if (e.value != null) { c.stats[e.stat] = e.value; c.statDelta[e.stat] = 0; }
          else if (c.stats[e.stat] != null) c.stats[e.stat] += e.delta;
          else c.statDelta[e.stat] = (c.statDelta[e.stat] || 0) + e.delta;
          break;
        case 'skill': case 'spell': {
          const m = e.t === 'skill' ? c.skills : c.spells;
          const prev = m.get(e.name);
          m.set(e.name, { name: e.name, level: e.level ?? prev?.level ?? null, since: prev?.since || p, upd: e.level != null ? p : prev?.upd || p });
          break;
        }
        case 'item': {
          const k = slug(e.item);
          const it = c.inv.get(k) || { id: k, name: e.item, qty: 0, first: p, last: p, hist: [] };
          it.qty = Math.max(0, it.qty + e.qty); it.last = p;
          it.hist.push({ p, qty: e.qty, how: e.how, from: e.from, to: e.to });
          c.inv.set(k, it);
          track(e.item, c, e, p);
          break;
        }
        case 'box': {
          const k = slug(e.name);
          const it = c.inv.get(k) || { id: k, name: e.name, qty: 0, first: p, last: p, hist: [], box: true };
          it.qty += e.opened ? -1 : 1; if (it.qty < 0) it.qty = 0; it.last = p;
          it.hist.push({ p, qty: e.opened ? -1 : 1, how: e.opened ? 'opened' : 'received' });
          c.inv.set(k, it);
          track(e.name, c, e, p);
          break;
        }
        case 'equip': c.equip[e.slot] = { item: e.item, p }; track(e.item, c, e, p); break;
        case 'unequip': if (c.equip[e.slot]?.item === e.item) delete c.equip[e.slot]; track(e.item, c, e, p); break;
        case 'achievement': if (!c.ach.some((a) => a.name === e.name)) c.ach.push({ name: e.name, p }); break;
        case 'quest': { const q = c.quests.get(e.name) || { name: e.name, start: p }; q.status = e.status; q.p = p; if (e.reward) q.reward = e.reward; c.quests.set(e.name, q); break; }
        case 'benefit': if (!c.benefits.has(e.name)) c.benefits.set(e.name, { name: e.name, summary: e.summary, source: e.source, p }); break;
        case 'buff': c.buffs.push({ name: e.name, summary: e.summary, p }); break;
        case 'sponsor': if (!c.sponsors.some((x) => x.name === e.value)) c.sponsors.push({ name: e.value, p }); break;
        case 'kills': c.kills = { v: e.value, p }; break;
        case 'fans': c.fans[e.kind] = { v: e.value, p }; break;
        case 'gold': c.gold = { v: e.value, p }; break;
        case 'xp': c.xp = { v: e.value, p }; break;
        case 'status':
          c.status = e.value;
          if (/^(died|dead\b|killed by)/i.test(e.value)) c.dead = p; // "killed a mayor" is not a death
          else if (/^(alive|revived|resurrected)/i.test(e.value)) c.dead = null;
          break;
      }
    }
  }
  // Item summaries are keyed by full name; index them by base key too.
  const about = new Map();
  for (const it of catalog.values()) {
    const k = baseKey(it.name);
    if (!about.has(k)) about.set(k, []);
    about.get(k).push(it);
  }
  return { chars, catalog, items, about };
}

function charLine(c) {
  const bits = [c.race, c.cls].filter(Boolean);
  return bits.length ? bits.join(' · ') : c.note || '';
}

function renderHome(r, st) {
  const book = BOOKS[r.book - 1];
  const chMax = book.chapters;
  let list = [...st.chars.values()].filter((c) => c.kind !== 'npc' || c.log.length || c.note);
  const counts = { All: list.length, Crawler: 0, Pet: 0, NPC: 0 };
  for (const c of list) counts[c.kind === 'crawler' ? 'Crawler' : c.kind === 'pet' ? 'Pet' : 'NPC']++;
  const kindMap = { Crawler: 'crawler', Pet: 'pet', NPC: 'npc' };
  if (ui.kind !== 'All') list = list.filter((c) => c.kind === kindMap[ui.kind]);
  if (!ui.showGone) list = list.filter((c) => !c.dead);
  const q = ui.q.trim().toLowerCase();
  if (q) list = list.filter((c) => `${c.name} ${c.race || ''} ${c.cls || ''} ${c.note || ''}`.toLowerCase().includes(q));
  const byDebut = (a, b) => (a.first.b - b.first.b) || (a.first.ch - b.first.ch) || (b.log.length - a.log.length);
  list.sort(ui.sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : ui.sort === 'level' ? (a, b) => (b.level ?? -1) - (a.level ?? -1) || byDebut(a, b) : ui.sort === 'activity' ? (a, b) => b.log.length - a.log.length : byDebut);
  const shown = list.slice(0, ui.limit);

  app.innerHTML = `
  <section class="hero">
    <div class="eyebrow">System message · spoiler shield active</div>
    <h1>Where are you in the dungeon?</h1>
    <p>Pick a book, and a chapter if you like. Every named crawler, pet and NPC met up to that moment appears below, with gear, skills and inventory as they stood.</p>
  </section>
  <section class="panel" aria-label="Bookmark">
    <div class="label">Book</div>
    <div class="books">${BOOKS.map((b) => `<button type="button" class="book" data-book="${b.n}" aria-pressed="${b.n === r.book}" ${b.ready ? '' : 'disabled title="Not extracted yet"'}><small>BOOK ${b.n}</small><span>${esc(b.title)}</span></button>`).join('')}</div>
    <div class="chrow">
      <div class="field"><label class="label" for="chap">Chapter <span style="font-weight:400;text-transform:none">(optional)</span></label>
        <div style="display:flex;align-items:center;gap:10px"><input id="chap" class="input mono" type="number" min="1" max="${chMax}" value="${r.ch ?? ''}" placeholder="End" style="width:130px"><span class="muted" style="font-size:13px">of ${chMax}</span></div></div>
      <input id="chrange" type="range" min="1" max="${chMax}" value="${r.ch ?? chMax}" aria-label="Chapter slider">
      <button type="button" class="btn" id="wholebook">Whole book</button>
    </div>
    <div class="bmline">
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2h10v12l-5-3-5 3z" fill="none" stroke="#F5B83D" stroke-width="1.5"/></svg>
      <span>Bookmark: <strong>Book ${r.book}, ${r.ch ? 'Chapter ' + r.ch : 'end of book'}</strong></span>
      <span class="muted" style="font-size:13px">· later books aren't even downloaded</span>
      <span class="url">${esc(href(r.book, r.ch))}</span>
    </div>
  </section>
  <section aria-label="Roster" style="display:flex;flex-direction:column;gap:14px">
    <div class="bar">
      <div><h2 style="font-size:26px">${list.length} characters known</h2><span class="muted" style="font-size:13px">Every named crawler, pet and NPC met so far. · <a href="${ihref(r.book, r.ch)}">Browse every item →</a></span></div>
      <div class="controls">
        ${['All', 'Crawler', 'Pet', 'NPC'].map((k) => `<button type="button" class="chip" data-kind="${k}" aria-pressed="${ui.kind === k}">${k} <span class="mono" style="opacity:.7">${counts[k]}</span></button>`).join('')}
        <label class="sr" for="sort">Sort characters</label>
        <select id="sort" class="input" style="font-size:13px">
          ${[['debut', 'Sort: first seen'], ['name', 'Sort: name'], ['level', 'Sort: level'], ['activity', 'Sort: most events']].map(([v, l]) => `<option value="${v}" ${ui.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        <label class="check"><input type="checkbox" id="showgone" ${ui.showGone ? 'checked' : ''}> Dead &amp; departed</label>
        <label class="sr" for="q">Filter characters</label>
        <input id="q" class="input" type="search" placeholder="Filter by name, race, class…" value="${esc(ui.q)}" style="width:250px">
      </div>
    </div>
    <div class="grid">${shown.map((c) => `
      <a class="card ${c.dead ? 'gone' : ''}" data-kind="${esc(c.kind)}" href="${href(r.book, r.ch, c.id)}">
        <div class="sigil" style="background:${colorFor(c.id)}">${esc(initials(c.name))}</div>
        <div class="meta">
          <div class="top-line"><span class="name">${esc(c.name)}</span><span class="lv">${c.level != null ? 'Lv ' + c.level : ''}</span></div>
          <span class="line">${esc(charLine(c))}</span>
          <div class="tags">
            <span class="t">${esc(c.kind)}</span><span class="t">since ${at(c.first)}</span>
            ${c.dead ? `<span class="t dead">died ${at(c.dead)}</span>` : ''}
            ${c.first.b === r.book ? '<span class="t new">new this book</span>' : ''}
          </div>
        </div>
      </a>`).join('')}
    </div>
    ${list.length === 0 ? '<p class="empty">No one matches that filter at this bookmark.</p>' : ''}
    ${list.length > shown.length ? `<button type="button" class="btn more" id="more">Show more (${list.length - shown.length} left)</button>` : ''}
  </section>`;

  app.querySelectorAll('.book').forEach((b) => b.onclick = () => { location.hash = href(+b.dataset.book, null); });
  const setCh = (v) => { const n = Math.max(1, Math.min(chMax, +v || 0)); location.hash = href(r.book, v === '' ? null : n); };
  app.querySelector('#chap').onchange = (e) => setCh(e.target.value);
  app.querySelector('#chrange').onchange = (e) => setCh(e.target.value);
  app.querySelector('#wholebook').onclick = () => { location.hash = href(r.book, null); };
  app.querySelectorAll('[data-kind]').forEach((b) => b.onclick = () => { ui.kind = b.dataset.kind; ui.limit = 60; render(); });
  app.querySelector('#sort').onchange = (e) => { ui.sort = e.target.value; render(); };
  app.querySelector('#showgone').onchange = (e) => { ui.showGone = e.target.checked; render(); };
  const qi = app.querySelector('#q');
  qi.oninput = (e) => { ui.q = e.target.value; ui.limit = 60; render(); const n = app.querySelector('#q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  const more = app.querySelector('#more'); if (more) more.onclick = () => { ui.limit += 60; render(); };
}

// Quality: the rarity the book states; else a box's tier or "Enchanted" from the name.
const QRANK = { mythic: 10, celestial: 9, legendary: 8, unique: 7, 'very rare': 6, epic: 6, platinum: 5.5, rare: 5, gold: 4.5, enchanted: 4, silver: 3.5, uncommon: 3, bronze: 2.5, iron: 2, copper: 1.5, common: 1 };
function quality(name, rarity) {
  const cap = (w) => w.replace(/\b\w/g, (x) => x.toUpperCase());
  if (rarity) return { label: cap(rarity), rank: QRANK[rarity.toLowerCase()] ?? 4, src: 'stated in the book' };
  const box = /\b(bronze|silver|gold|platinum|legendary|celestial|iron|copper|adamantine)\b[^()]*\bbox\b/i.exec(name);
  if (box) return { label: cap(box[1].toLowerCase()) + ' box', rank: QRANK[box[1].toLowerCase()] ?? 4, src: "from the box's name" };
  if (/^enchanted\b|\(enchanted\)/i.test(name)) return { label: 'Enchanted', rank: QRANK.enchanted, src: "from the item's name" };
  return { label: '', rank: 0, src: '' };
}
const qualityCell = (q) => (q.label ? `<span title="Quality ${esc(q.src)}" style="color:${RARITY[q.label.toLowerCase()] || 'var(--text2)'}">${esc(q.label)}${q.src === 'stated in the book' ? '' : '<span class="muted">*</span>'}</span>` : '<span class="muted">—</span>');
// Sortable table headers. state = { k, dir }; cols = [[key, label, isNum]]
function sortHead(cols, state, attr) {
  return `<thead><tr>${cols.map(([k, l, num]) => {
    const on = state.k === k;
    return `<th class="${num ? 'num' : ''}" aria-sort="${on ? (state.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" class="sorth" ${attr}="${k}">${l}<span aria-hidden="true">${on ? (state.dir > 0 ? '▲' : '▼') : '↕'}</span></button></th>`;
  }).join('')}</tr></thead>`;
}
function sortBy(rows, state, getters) {
  const g = getters[state.k];
  if (!g) return rows;
  return rows.sort((a, b) => {
    const x = g(a), y = g(b);
    const blankX = x === '' || x == null, blankY = y === '' || y == null;
    if (blankX !== blankY) return blankX ? 1 : -1; // blanks always last
    return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * state.dir;
  });
}
const pNum = (p) => (p ? p.b * 1000 + p.ch : null);

function itemCat(it, catalog) { return catalog.get(it.id)?.cat || (it.box ? 'loot box' : guessCat(it.name)); }
function itemRarity(it, catalog) { return catalog.get(it.id)?.rarity || null; }

function skillRows(map, empty) {
  const rows = [...map.values()].sort((a, b) => (b.level ?? -1) - (a.level ?? -1) || a.name.localeCompare(b.name));
  if (!rows.length) return `<p class="empty">${empty}</p>`;
  const max = Math.max(15, ...rows.map((s) => s.level || 0));
  return rows.map((s) => `<div class="skill"><div class="sl"><b>${esc(s.name)}</b><span>${s.level != null ? s.level : '?'}</span></div>
    <div class="track"><div style="width:${Math.round(((s.level || 0) / max) * 100)}%"></div></div><small>since ${at(s.since)}${s.upd && s.level != null ? ` · level as of ${at(s.upd)}` : ''}</small></div>`).join('');
}

function inventoryPanel(c, st, r) {
  const items = [...c.inv.values()];
  const cats = ['All', ...new Set(items.map((it) => itemCat(it, st.catalog)))].slice(0, 12);
  const q = ui.iq.trim().toLowerCase();
  const rows = items
    .filter((it) => ui.ishowGone || it.qty > 0)
    .filter((it) => ui.icat === 'All' || itemCat(it, st.catalog) === ui.icat)
    .filter((it) => !q || `${it.name} ${itemCat(it, st.catalog)} ${st.catalog.get(it.id)?.summary || ''}`.toLowerCase().includes(q))
    .sort((a, b) => (b.qty > 0) - (a.qty > 0) || (a.first.b - b.first.b) || (a.first.ch - b.first.ch));
  sortBy(rows, ui.isort, { name: (it) => it.name, quality: (it) => quality(it.name, itemRarity(it, st.catalog)).rank || null, type: (it) => itemCat(it, st.catalog), qty: (it) => it.qty, first: (it) => pNum(it.first), last: (it) => pNum(it.last) });
  const sel = ui.sel && c.inv.get(ui.sel);
  const def = sel && st.catalog.get(sel.id);
  return `<section class="panel" aria-labelledby="inv" style="display:flex;flex-direction:column;gap:12px">
    <div class="bar"><h2 id="inv" style="margin:0">Inventory <span class="mono muted" style="font-size:14px">${rows.length} of ${items.length}</span></h2>
      <label class="check"><input type="checkbox" id="igone" ${ui.ishowGone ? 'checked' : ''}> Show used / lost items</label></div>
    <div class="search"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="none" stroke="#A39E95" stroke-width="1.6"/><path d="M12 12l4 4" stroke="#A39E95" stroke-width="1.6"/></svg>
      <label class="sr" for="iq">Search inventory</label><input id="iq" class="input" type="search" placeholder="Search items, e.g. potion, scroll, box…" value="${esc(ui.iq)}"></div>
    <div class="controls">${cats.map((k) => `<button type="button" class="chip" data-icat="${esc(k)}" aria-pressed="${ui.icat === k}">${esc(k)}</button>`).join('')}</div>
    ${rows.length ? `<div class="tablebox"><table>${sortHead([['name', 'ITEM'], ['quality', 'QUALITY'], ['type', 'TYPE'], ['qty', 'QTY', true], ['first', 'FIRST GOT'], ['last', 'LAST CHANGE']], ui.isort, 'data-isort')}<tbody>
      ${rows.map((it) => `<tr class="${it.qty > 0 ? '' : 'gone'} ${ui.sel === it.id ? 'sel' : ''}">
        <td><button type="button" class="itembtn" data-item="${esc(it.id)}" style="color:${RARITY[itemRarity(it, st.catalog)] || 'var(--text)'}">${esc(it.name)}</button></td>
        <td style="font-size:13px">${qualityCell(quality(it.name, itemRarity(it, st.catalog)))}</td>
        <td style="color:var(--text2)">${esc(itemCat(it, st.catalog))}</td><td class="num">${it.qty.toLocaleString('en')}</td>
        <td class="when">${at(it.first)}</td><td class="when">${at(it.last)}</td></tr>`).join('')}
      </tbody></table></div>` : `<p class="empty">${items.length ? 'Nothing matches.' : 'No items recorded for this character yet.'}</p>`}
    ${sel ? `<div class="detail"><div>
        <h3 style="color:${RARITY[itemRarity(sel, st.catalog)] || 'var(--text)'}">${esc(sel.name)}</h3>
        <span class="muted" style="font-size:13px">${esc([itemRarity(sel, st.catalog), itemCat(sel, st.catalog)].filter(Boolean).join(' · '))} · held ×${sel.qty}</span>
        <div class="label" style="font-size:11px;margin-top:6px">What it does</div>
        <div style="color:var(--text2)">${def?.summary ? esc(def.summary) : 'No summary yet.'}</div>
        ${def ? `<div class="muted" style="font-size:12px">First described ${at(def.first)}.</div>` : ''}
        <a class="btn" href="${ihref(r.book, r.ch, baseKey(sel.name))}" style="align-self:flex-start;margin-top:6px;height:36px;display:inline-flex;align-items:center">Who else has had it, and where it's named →</a>
      </div><div>
        <div class="label" style="font-size:11px">History</div>
        ${sel.hist.map((h) => `<div class="hist"><span>${at(h.p)}</span><span>${h.qty > 0 ? '+' : ''}${h.qty} ${esc(h.how || '')}${h.from ? ' from ' + esc(h.from) : ''}${h.to ? ' to ' + esc(h.to) : ''}</span></div>`).join('')}
        <button type="button" class="btn" id="isclose" style="align-self:flex-start;margin-top:6px;height:36px">Close</button>
      </div></div>` : ''}
  </section>`;
}

function logText(e) {
  switch (e.t) {
    case 'level': return `Reached level ${e.level}`;
    case 'race': return `Race: ${e.value}`;
    case 'class': return `Class: ${e.value}`;
    case 'title': return `Title: ${e.value}`;
    case 'stat': return e.value != null ? `${e.stat} is ${e.value}` : `${e.stat} ${e.delta > 0 ? '+' : ''}${e.delta}`;
    case 'skill': return `Skill ${e.name}${e.level != null ? ' → level ' + e.level : ''}`;
    case 'spell': return `Spell ${e.name}${e.level != null ? ' → level ' + e.level : ''}`;
    case 'item': return `${e.qty > 0 ? '+' : ''}${e.qty} ${e.item}${e.how ? ' (' + e.how + ')' : ''}${e.from ? ' from ' + e.from : ''}${e.to ? ' to ' + e.to : ''}`;
    case 'equip': return `Equipped ${e.item} (${e.slot})`;
    case 'unequip': return `Took off ${e.item} (${e.slot})`;
    case 'box': return `${e.opened ? 'Opened' : 'Received'} ${e.name}`;
    case 'achievement': return `Achievement: ${e.name}`;
    case 'status': return `Status: ${e.value}`;
    case 'quest': return `Quest ${e.status}: ${e.name}${e.reward ? ' (reward: ' + e.reward + ')' : ''}`;
    case 'benefit': return `Benefit: ${e.name}${e.summary ? ' (' + e.summary + ')' : ''}`;
    case 'buff': return `Effect: ${e.name}${e.summary ? ' (' + e.summary + ')' : ''}`;
    case 'sponsor': return `Sponsor: ${e.value}`;
    case 'kills': return `Kill count: ${e.value.toLocaleString('en')}`;
    case 'fans': return `${e.kind}: ${e.value.toLocaleString('en')}`;
    case 'gold': return `Gold balance: ${e.value.toLocaleString('en')}`;
    case 'xp': return `XP: ${e.value.toLocaleString('en')}`;
    default: return e.t;
  }
}

function renderChar(r, st) {
  const c = st.chars.get(r.char);
  if (!c) {
    app.innerHTML = `<section class="panel"><h1 style="font-size:28px">Not met yet</h1><p class="muted">Nobody by that name has appeared by Book ${r.book}${r.ch ? ', Chapter ' + r.ch : ''}. Move your bookmark forward, or go back to the <a href="${href(r.book, r.ch)}">roster</a>.</p></section>`;
    return;
  }
  const tabs = [['overview', 'Overview'], ['sheet', 'Full sheet'], ['inventory', 'Inventory'], ['skills', 'Skills & spells'], ['quests', `Quests & perks (${c.quests.size + c.benefits.size})`], ['achievements', `Achievements (${c.ach.length})`], ['history', 'History']];
  const num = (o) => (o ? `<span title="as of ${at(o.p)}">${o.v.toLocaleString('en')}</span>` : '—');
  const facts = [['Kills', num(c.kills)], ['Gold', num(c.gold)], ...Object.entries(c.fans).map(([k, v]) => [k[0].toUpperCase() + k.slice(1), num(v)]), ...(c.xp ? [['XP', num(c.xp)]] : [])]
    .filter(([, v]) => v !== '—');
  const progress = (facts.length || c.sponsors.length) ? `<section class="panel"><h2>Progress</h2><div class="slots">${facts.map(([k, v]) => `<div class="slot"><small>${esc(k)}</small><span class="mono">${v}</span></div>`).join('')}</div>${c.sponsors.length ? `<div class="label" style="font-size:11px;margin-top:12px">Sponsors</div><div class="tags">${c.sponsors.map((x) => `<span class="t" style="font-size:13px">${esc(x.name)} · ${at(x.p)}</span>`).join('')}</div>` : ''}</section>` : '';
  const qlist = [...c.quests.values()];
  const questsPanel = `<section class="panel"><h2>Quests</h2>${qlist.length ? `<div class="ach">${qlist.map((q) => `<div style="flex-direction:column"><div style="display:flex;justify-content:space-between;gap:10px"><span>${esc(q.name)}</span><small>${esc(q.status)} · ${at(q.p)}</small></div>${q.reward ? `<span class="muted" style="font-size:13px">Reward: ${esc(q.reward)}</span>` : ''}</div>`).join('')}</div>` : '<p class="empty">No quests recorded yet.</p>'}</section>`;
  const perksPanel = `<section class="panel"><h2>Benefits</h2>${c.benefits.size ? `<div class="ach">${[...c.benefits.values()].map((x) => `<div style="flex-direction:column"><div style="display:flex;justify-content:space-between;gap:10px"><span>${esc(x.name)}</span><small>${esc(x.source || '')} ${at(x.p)}</small></div>${x.summary ? `<span class="muted" style="font-size:13px">${esc(x.summary)}</span>` : ''}</div>`).join('')}</div>` : '<p class="empty">No benefits recorded yet.</p>'}</section>`;
  const buffsPanel = c.buffs.length ? `<section class="panel"><h2>Effects &amp; buffs</h2><div class="log">${c.buffs.slice().reverse().map((x) => `<div><span class="at">${at(x.p)}</span><span>${esc(x.name)}${x.summary ? ` <span class="muted">· ${esc(x.summary)}</span>` : ''}</span></div>`).join('')}</div></section>` : '';
  const tab = tabs.some(([k]) => k === r.tab) ? r.tab : 'overview';
  const stat = (k) => c.stats[k] != null ? c.stats[k] : c.statDelta[k] ? `+${c.statDelta[k]}` : '—';
  const slots = Object.entries(c.equip).sort((a, b) => SLOT_ORDER.indexOf(a[0]) - SLOT_ORDER.indexOf(b[0]));
  const equipped = `<section class="panel"><h2>Equipped</h2>${slots.length ? `<div class="slots">${slots.map(([s, v]) => `<div class="slot"><small>${esc(s)}</small><span><a href="${ihref(r.book, r.ch, baseKey(v.item))}" style="color:inherit">${esc(v.item)}</a></span><div class="muted" style="font-size:12px">since ${at(v.p)}</div></div>`).join('')}</div>` : '<p class="empty">No gear recorded as worn.</p>'}</section>`;
  const skills = `<section class="panel"><h2>Skills</h2>${skillRows(c.skills, 'No skills recorded yet.')}</section>`;
  const spells = `<section class="panel"><h2>Spells</h2>${skillRows(c.spells, 'No spells recorded yet.')}</section>`;
  const ach = `<section class="panel"><h2>Achievements</h2>${c.ach.length ? `<div class="ach">${c.ach.map((a) => `<div><span>${esc(a.name)}</span><small>${at(a.p)}</small></div>`).join('')}</div>` : '<p class="empty">None recorded yet.</p>'}</section>`;
  const recent = c.log.slice().reverse();
  const history = (n) => `<section class="panel"><h2>${n ? 'Latest changes' : 'Everything, newest first'}</h2>${recent.length ? `<div class="log">${(n ? recent.slice(0, n) : recent).map((e) => `<div><span class="at">${at({ b: e.b, ch: e.ch })}</span><span class="k" style="color:${KIND_COLORS[e.t] || 'var(--muted)'}">${esc(e.t)}</span><span>${esc(logText(e))}</span></div>`).join('')}</div>` : '<p class="empty">Nothing recorded yet.</p>'}</section>`;

  let body;
  if (tab === 'overview') body = `<div class="cols"><div class="side">${progress}${equipped}${gearSheet(c, st, r, true)}${skills}${c.spells.size ? spells : ''}</div><div class="mainc">${inventoryPanel(c, st, r)}${history(12)}</div></div>`;
  else if (tab === 'sheet') body = `<div class="cols"><div class="mainc">${gearSheet(c, st, r, false)}</div><div class="side">${equipped}${progress}</div></div>`;
  else if (tab === 'quests') body = `<div class="cols"><div class="mainc">${questsPanel}${perksPanel}</div><div class="side">${buffsPanel || '<section class="panel"><h2>Effects &amp; buffs</h2><p class="empty">None recorded yet.</p></section>'}</div></div>`;
  else if (tab === 'inventory') body = inventoryPanel(c, st, r);
  else if (tab === 'skills') body = `<div class="cols"><div class="mainc">${skills}</div><div class="side">${spells}</div></div>`;
  else if (tab === 'achievements') body = ach;
  else body = history(0);

  app.innerHTML = `
  <div><a href="${href(r.book, r.ch)}" style="display:inline-flex;align-items:center;gap:6px;min-height:44px">‹ Roster</a></div>
  <section class="charhead">
    <div class="sigil big" style="background:${colorFor(c.id)}">${esc(initials(c.name))}</div>
    <div class="who">
      <div class="eyebrow" style="color:var(--muted)">${esc(c.kind)}${c.status ? ' · ' + esc(c.status) : ''}</div>
      <h1>${esc(c.name)}</h1>
      <div class="tags">
        ${c.race ? `<span class="t" style="font-size:13px">Race: ${esc(c.race)}</span>` : ''}
        ${c.cls ? `<span class="t" style="font-size:13px">Class: ${esc(c.cls)}</span>` : ''}
        <span class="t" style="font-size:13px">First seen: ${at(c.first)}</span>
        ${c.dead ? `<span class="t dead" style="font-size:13px">Died ${at(c.dead)}</span>` : ''}
        ${c.titles.map((t) => `<span class="t" style="font-size:13px">${esc(t)}</span>`).join('')}
      </div>
      ${c.note ? `<p class="muted" style="margin:4px 0 0">${esc(c.note)}</p>` : ''}
    </div>
    <div class="stats">
      <div class="stat lvl"><div>LEVEL</div><div>${c.level ?? '—'}</div></div>
      ${STAT_KEYS.map((k) => `<div class="stat"><div>${k}</div><div>${stat(k)}</div></div>`).join('')}
    </div>
  </section>
  <nav class="tabs" role="tablist" aria-label="Sheet sections">${tabs.map(([k, l]) => `<a role="tab" class="tab" aria-selected="${k === tab}" href="${href(r.book, r.ch, c.id, k)}" style="display:inline-flex;align-items:center">${esc(l)}</a>`).join('')}</nav>
  ${body}`;

  const rer = (keepFocus) => { render().then(() => { if (keepFocus) { const n = app.querySelector('#iq'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } } }); };
  const iq = app.querySelector('#iq'); if (iq) iq.oninput = (e) => { ui.iq = e.target.value; rer(true); };
  const ig = app.querySelector('#igone'); if (ig) ig.onchange = (e) => { ui.ishowGone = e.target.checked; rer(); };
  app.querySelectorAll('[data-icat]').forEach((b) => b.onclick = () => { ui.icat = b.dataset.icat; rer(); });
  app.querySelectorAll('[data-item]').forEach((b) => b.onclick = () => { ui.sel = b.dataset.item; rer(); });
  app.querySelectorAll('[data-isort]').forEach((b) => b.onclick = () => { const k = b.dataset.isort; ui.isort = { k, dir: ui.isort.k === k ? -ui.isort.dir : (['qty', 'quality', 'last'].includes(k) ? -1 : 1) }; rer(); });
  const cl = app.querySelector('#isclose'); if (cl) cl.onclick = () => { ui.sel = null; rer(); };
}

// Gear bonuses: add up what each worn item says it gives.
function wornBonuses(c, st) {
  const seen = new Set();
  const rows = [];
  for (const [slot, v] of Object.entries(c.equip).sort((a, b) => SLOT_ORDER.indexOf(a[0]) - SLOT_ORDER.indexOf(b[0]))) {
    const k = baseKey(v.item);
    if (seen.has(v.item)) continue;
    seen.add(v.item);
    const exact = st.catalog.get(slug(v.item));
    const alts = st.about.get(k) || [];
    const summary = exact?.summary || (alts.length === 1 ? alts[0].summary : '') || '';
    const fromSum = parseBonuses(summary);
    const fromName = parseBonuses(v.item);
    const stat = fromSum.stat.length ? fromSum.stat : fromName.stat;
    const skill = new Map();
    for (const x of [...fromName.skill, ...fromSum.skill]) skill.set(x.s, Math.max(skill.get(x.s) || 0, x.v));
    rows.push({ slot, item: v.item, key: k, p: v.p, summary, stat, skill: [...skill].map(([s, n]) => ({ s, v: n })) });
  }
  const flat = {}, pct = {}, skills = new Map();
  for (const row of rows) {
    for (const b of row.stat) (b.pct ? pct : flat)[b.s] = ((b.pct ? pct : flat)[b.s] || 0) + b.v;
    for (const b of row.skill) skills.set(b.s, (skills.get(b.s) || 0) + b.v);
  }
  return { rows, flat, pct, skills };
}
const sign = (n) => (n > 0 ? '+' : '') + (Math.round(n * 10) / 10);
function bonusText(row) {
  // Group identical bonuses: five "+3% X" become "+3% all stats".
  const groups = new Map();
  for (const b of row.stat) { const k = `${sign(b.v)}${b.pct ? '%' : ''}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b.s); }
  const stats = [...groups].map(([k, ss]) => (STAT_KEYS.every((x) => ss.includes(x)) ? `${k} all stats` : ss.map((x) => `${k} ${x}`).join(', ')));
  return [...stats, ...row.skill.map((b) => `${sign(b.v)} ${b.s}`)].join(', ');
}

function gearSheet(c, st, r, compact) {
  const g = wornBonuses(c, st);
  if (compact && !g.rows.length) return '';
  const any = g.rows.some((x) => x.stat.length || x.skill.length);
  const stated = (k) => c.stats[k];
  const statRows = STAT_KEYS.map((k) => {
    const f = g.flat[k] || 0, pc = g.pct[k] || 0;
    const base = stated(k);
    const est = base != null && (f || pc) ? Math.round((base + f) * (1 + pc / 100)) : null;
    return `<tr><td><b>${k}</b></td><td class="num">${base ?? (c.statDelta[k] ? sign(c.statDelta[k]) : '—')}</td>
      <td class="num">${[f ? sign(f) : '', pc ? sign(pc) + '%' : ''].filter(Boolean).join(' · ') || '<span class="muted">—</span>'}</td>
      <td class="num">${est != null ? `<b>${est}</b>` : '<span class="muted">—</span>'}</td></tr>`;
  }).join('');
  const skillRows2 = [...g.skills].map(([s, v]) => {
    const own = c.skills.get(s) || c.spells.get(s);
    return `<tr><td>${esc(s)}</td><td class="num">${own?.level ?? '—'}</td><td class="num">${sign(v)}</td><td class="num">${own?.level != null ? `<b>${own.level + v}</b>` : '<span class="muted">—</span>'}</td></tr>`;
  }).join('');
  const per = g.rows.map((x) => `<div style="flex-direction:column;align-items:stretch"><div style="display:flex;justify-content:space-between;gap:10px"><a href="${ihref(r.book, r.ch, x.key)}">${esc(x.item)}</a><small>${esc(x.slot)}</small></div>
    <span style="font-size:13px;color:${x.stat.length || x.skill.length ? 'var(--accent)' : 'var(--muted)'}">${esc(bonusText(x) || 'No stat bonus listed')}</span>
    ${!compact && x.summary ? `<span class="muted" style="font-size:13px">${esc(x.summary)}</span>` : ''}</div>`).join('');
  const note = `<p class="muted" style="font-size:12px;margin:10px 0 0">Bonuses are read from each worn item's name and summary, then added up. "Book says" is the last stat the books gave, which may already include gear, so treat "With gear" as an estimate. Percent bonuses are applied after flat ones.</p>`;
  if (compact) return `<section class="panel"><h2>Gear bonuses</h2>${any ? `<div class="tablebox"><table><thead><tr><th>STAT</th><th class="num">BOOK SAYS</th><th class="num">GEAR</th><th class="num">WITH GEAR</th></tr></thead><tbody>${statRows}</tbody></table></div>` : '<p class="empty">Nothing worn lists a stat bonus.</p>'}
    <a href="${href(r.book, r.ch, c.id, 'sheet')}" style="display:inline-block;margin-top:10px">Full sheet, item by item →</a></section>`;
  return `<section class="panel"><h2>Character sheet with gear</h2>
    <div class="tablebox"><table><thead><tr><th>STAT</th><th class="num">BOOK SAYS</th><th class="num">FROM GEAR</th><th class="num">WITH GEAR (EST.)</th></tr></thead><tbody>${statRows}</tbody></table></div>
    ${g.skills.size ? `<h3 style="margin:18px 0 8px;font-size:17px">Skill boosts from gear</h3><div class="tablebox"><table><thead><tr><th>SKILL</th><th class="num">OWN LEVEL</th><th class="num">GEAR</th><th class="num">TOTAL</th></tr></thead><tbody>${skillRows2}</tbody></table></div>` : ''}
    <h3 style="margin:18px 0 8px;font-size:17px">Worn items (${g.rows.length})</h3>
    ${g.rows.length ? `<div class="ach">${per}</div>` : '<p class="empty">No gear recorded as worn.</p>'}
    ${note}</section>`;
}

// One item across every character: who had it, what happened to it, where it's named.
function itemEventText(e, st) {
  const who = st.chars.get(e.c)?.name || e.c;
  switch (e.t) {
    case 'item': return `${who} ${e.qty > 0 ? 'got' : 'lost'} ${Math.abs(e.qty) !== 1 ? Math.abs(e.qty) + '× ' : ''}${e.item}${e.how ? ' (' + e.how + ')' : ''}${e.from ? ' from ' + e.from : ''}${e.to ? ' → ' + e.to : ''}`;
    case 'box': return `${who} ${e.opened ? 'opened' : 'received'} ${e.name}`;
    case 'equip': return `${who} put on ${e.item}${e.slot ? ' (' + e.slot + ')' : ''}`;
    case 'unequip': return `${who} took off ${e.item}`;
    default: return `${who}: ${logText(e)}`;
  }
}

function renderItem(r, st, mentionBooks, books) {
  const it = st.items.get(r.item);
  const about = st.about.get(r.item) || [];
  if (!it && !about.length) {
    app.innerHTML = `<section class="panel"><h1 style="font-size:28px">Not seen yet</h1><p class="muted">No one has had that item by Book ${r.book}${r.ch ? ', Chapter ' + r.ch : ''}. Move your bookmark forward, or <a href="${ihref(r.book, r.ch)}">browse every item</a>.</p></section>`;
    return;
  }
  const name = it?.name || baseName(about[0].name);
  document.title = `${name} · Crawler Codex`;
  const variants = [...new Set([...(it?.names || []), ...about.map((a) => a.name)])].filter((n) => n !== name);
  const cat = about.find((a) => a.cat)?.cat || guessCat(name);
  const rarity = about.find((a) => a.rarity)?.rarity || null;
  const q = [quality(name, rarity), ...[...(it?.names || [])].map((n) => quality(n, null))].sort((a, b) => b.rank - a.rank)[0];
  const summaries = [...new Map(about.filter((a) => a.summary).map((a) => [a.summary, a])).values()];
  const ev = (it?.ev || []).slice().sort((a, b) => pAfter(a.p, b.p));

  // Owners: everyone with an event for this item, with what they hold and wear now.
  const owners = new Map();
  for (const e of ev) {
    const o = owners.get(e.c) || { c: st.chars.get(e.c), first: e.p, last: e.p, qty: 0, wearing: null };
    o.last = e.p;
    owners.set(e.c, o);
  }
  for (const o of owners.values()) {
    if (!o.c) continue;
    for (const inv of o.c.inv.values()) if (baseKey(inv.name) === r.item) o.qty += inv.qty;
    for (const [slot, v] of Object.entries(o.c.equip)) if (baseKey(v.item) === r.item) o.wearing = slot;
  }
  const ownerList = [...owners.values()].filter((o) => o.c).sort((a, b) => (!!b.wearing - !!a.wearing) || (b.qty > 0) - (a.qty > 0) || pAfter(a.first, b.first));
  const nowCount = ownerList.filter((o) => o.qty > 0 || o.wearing).length;

  // Mentions: chapters that name it, up to the bookmark.
  const evCh = new Set(ev.map((e) => `${e.p.b}:${e.p.ch}`));
  const pick = (part) => {
    const out = [];
    mentionBooks.forEach((m, i) => {
      const b = books[i];
      for (const [ch, n] of (m[part] || {})[r.item] || []) if (b < r.book || r.ch == null || ch <= r.ch) out.push({ b, ch, n });
    });
    return out;
  };
  const ment = pick('full');
  // A bare "beanie" before this beanie exists is some other beanie: only count from its first appearance.
  const since = pNum(it?.first || about[0]?.first);
  const loose = pick('short').filter((x) => since == null || pNum(x) >= since);
  const word = mentionBooks.map((m) => (m.word || {})[r.item]).find(Boolean);
  const totalNamed = ment.reduce((a, x) => a + x.n, 0);
  const chips = (xs) => {
    const byBook = new Map();
    for (const x of xs) { if (!byBook.has(x.b)) byBook.set(x.b, []); byBook.get(x.b).push(x); }
    return [...byBook].map(([b, ys]) => `<div class="label" style="font-size:11px;margin-top:8px">Book ${b} · ${ys.length} chapter${ys.length === 1 ? '' : 's'}</div>
      <div class="tags">${ys.map((x) => `<span class="t ${evCh.has(`${x.b}:${x.ch}`) ? 'new' : ''}" style="font-size:13px" title="${x.n} mention${x.n === 1 ? '' : 's'}${evCh.has(`${x.b}:${x.ch}`) ? ', and it changed hands or was worn' : ''}">Ch ${x.ch}${x.n > 1 ? ' ×' + x.n : ''}</span>`).join('')}</div>`).join('');
  };
  const bon = parseBonuses(summaries.map((s) => s.summary).join('. '));
  const bonNames = parseBonuses(it ? [...it.names].join('. ') : '');
  const bonus = bonusText({ stat: bon.stat.length ? bon.stat : bonNames.stat, skill: bon.skill.length ? bon.skill : bonNames.skill });

  app.innerHTML = `
  <div><a href="${ihref(r.book, r.ch)}" style="display:inline-flex;align-items:center;gap:6px;min-height:44px">‹ All items</a></div>
  <section class="charhead">
    <div class="who">
      <div class="eyebrow" style="color:var(--muted)">${esc([q.label, cat].filter(Boolean).join(' · '))}${q.label && q.src !== 'stated in the book' ? ` <span style="text-transform:none;letter-spacing:0">(quality ${esc(q.src)})</span>` : ''}</div>
      <h1 style="color:${RARITY[rarity] || 'var(--text)'}">${esc(name)}</h1>
      <div class="tags">
        <span class="t" style="font-size:13px">First seen: ${at(it?.first || about[0]?.first)}</span>
        <span class="t" style="font-size:13px">${ownerList.length} ${ownerList.length === 1 ? 'owner' : 'owners'} so far</span>
        <span class="t" style="font-size:13px">${nowCount} holding or wearing it now</span>
        ${ment.length ? `<span class="t" style="font-size:13px">Named ${totalNamed}× in ${ment.length} chapter${ment.length === 1 ? '' : 's'}</span>` : ''}
        ${bonus ? `<span class="t new" style="font-size:13px">${esc(bonus)}</span>` : ''}
      </div>
      ${summaries.map((s) => `<p class="muted" style="margin:6px 0 0">${variants.length && summaries.length > 1 ? `<b style="color:var(--text2)">${esc(s.name)}:</b> ` : ''}${esc(s.summary)}</p>`).join('')}
      ${variants.length ? `<p class="muted" style="margin:6px 0 0;font-size:13px">Also listed as: ${variants.map(esc).join(' · ')}</p>` : ''}
    </div>
  </section>
  <div class="cols">
    <div class="side">
      <section class="panel"><h2>Who's had it</h2>${ownerList.length ? `<div class="ach">${ownerList.map((o) => `<div style="flex-direction:column;align-items:stretch">
        <div style="display:flex;justify-content:space-between;gap:10px"><a href="${href(r.book, r.ch, o.c.id)}">${esc(o.c.name)}</a><small>${o.wearing ? 'wearing (' + esc(o.wearing) + ')' : o.qty > 0 ? 'holds ×' + o.qty : 'no longer has it'}</small></div>
        <span class="muted" style="font-size:12px">first ${at(o.first)}${pAfter(o.last, o.first) ? ' · last change ' + at(o.last) : ''}</span></div>`).join('')}</div>` : '<p class="empty">Nobody is recorded as owning it yet.</p>'}</section>
      <section class="panel"><h2>Named in the text</h2>
        <h3 style="font-size:15px;margin:0">By its full name</h3>
        ${ment.length ? chips(ment) : '<p class="empty" style="margin:4px 0 0">Not written out in full up to your bookmark.</p>'}
        ${loose.length ? `<h3 style="font-size:15px;margin:16px 0 0">Just “${esc(word)}”</h3>${chips(loose)}
          <p class="muted" style="font-size:12px;margin:6px 0 0">Chapters from its first appearance on that use only the short name. Most will mean this item, but some may mean a different ${esc(word)}.</p>` : ''}
        <p class="muted" style="font-size:12px;margin:12px 0 0">Highlighted chapters are where it also changed hands or was put on. Very common names are skipped.</p></section>
    </div>
    <div class="mainc">
      <section class="panel"><h2>Timeline</h2>${ev.length ? `<div class="log">${ev.map((e) => `<div><span class="at">${at(e.p)}</span><span class="k" style="color:${KIND_COLORS[e.t] || 'var(--muted)'}">${esc(e.t === 'item' ? (e.qty > 0 ? 'got' : 'lost') : e.t)}</span><span><a href="${href(r.book, r.ch, e.c)}" style="color:inherit">${esc(itemEventText(e, st))}</a></span></div>`).join('')}</div>` : '<p class="empty">No changes recorded yet.</p>'}</section>
    </div>
  </div>`;
}

function renderItems(r, st) {
  const q = (ui.itq || '').trim().toLowerCase();
  let list = [...st.items.values()].map((it) => {
    const owners = new Set(it.ev.map((e) => e.c));
    const now = [];
    for (const id of owners) {
      const c = st.chars.get(id);
      if (!c) continue;
      let qty = 0; let wear = false;
      for (const inv of c.inv.values()) if (baseKey(inv.name) === it.key) qty += inv.qty;
      for (const v of Object.values(c.equip)) if (baseKey(v.item) === it.key) wear = true;
      if (qty > 0 || wear) now.push(c.name);
    }
    const ab = st.about.get(it.key) || [];
    const rarity = ab.find((a) => a.rarity)?.rarity;
    const q = [quality(it.name, rarity), ...[...it.names].map((n) => quality(n, null))].sort((a, b) => b.rank - a.rank)[0];
    return { it, owners: owners.size, now, cat: ab.find((a) => a.cat)?.cat || guessCat(it.name), rarity, q, summary: ab.find((a) => a.summary)?.summary || '' };
  });
  if (q) list = list.filter((x) => `${x.it.name} ${[...x.it.names].join(' ')} ${x.cat} ${x.summary} ${x.now.join(' ')}`.toLowerCase().includes(q));
  list.sort((a, b) => b.owners - a.owners || b.it.ev.length - a.it.ev.length || a.it.name.localeCompare(b.it.name));
  sortBy(list, ui.itsort, { name: (x) => x.it.name, quality: (x) => x.q.rank || null, type: (x) => x.cat, owners: (x) => x.owners, now: (x) => x.now.length, first: (x) => pNum(x.it.first) });
  const lim = ui.itlimit || 100;
  app.innerHTML = `
  <div><a href="${href(r.book, r.ch)}" style="display:inline-flex;align-items:center;gap:6px;min-height:44px">‹ Roster</a></div>
  <section class="panel" style="display:flex;flex-direction:column;gap:12px">
    <div class="bar"><h1 style="font-size:28px;margin:0">Every item <span class="mono muted" style="font-size:15px">${list.length}</span></h1>
      <span class="muted" style="font-size:13px">Click a column to sort. Quality marked * comes from the item's name, not the book.</span></div>
    <div class="search"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="none" stroke="#A39E95" stroke-width="1.6"/><path d="M12 12l4 4" stroke="#A39E95" stroke-width="1.6"/></svg>
      <label class="sr" for="itq">Search items</label><input id="itq" class="input" type="search" placeholder="Search every item, e.g. beanie, ring, dynamite…" value="${esc(ui.itq || '')}"></div>
    ${list.length ? `<div class="tablebox"><table>${sortHead([['name', 'ITEM'], ['quality', 'QUALITY'], ['type', 'TYPE'], ['owners', 'OWNERS', true], ['now', 'HAS IT NOW'], ['first', 'FIRST SEEN']], ui.itsort, 'data-itsort')}<tbody>
      ${list.slice(0, lim).map((x) => `<tr><td><a href="${ihref(r.book, r.ch, x.it.key)}" style="font-weight:600;color:${RARITY[x.rarity] || 'var(--text)'}">${esc(x.it.name)}</a></td>
        <td style="font-size:13px">${qualityCell(x.q)}</td>
        <td style="color:var(--text2)">${esc(x.cat)}</td><td class="num">${x.owners}</td>
        <td style="color:var(--text2);font-size:13px">${esc(x.now.slice(0, 3).join(', '))}${x.now.length > 3 ? ` +${x.now.length - 3}` : ''}</td><td class="when">${at(x.it.first)}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="empty">Nothing matches.</p>'}
    ${list.length > lim ? `<button type="button" class="btn more" id="itmore">Show more (${list.length - lim} left)</button>` : ''}
  </section>`;
  const qi = app.querySelector('#itq');
  qi.oninput = (e) => { ui.itq = e.target.value; ui.itlimit = 100; renderItems(r, st); const n = app.querySelector('#itq'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  app.querySelectorAll('[data-itsort]').forEach((b) => b.onclick = () => { const k = b.dataset.itsort; ui.itsort = { k, dir: ui.itsort.k === k ? -ui.itsort.dir : (['owners', 'now', 'quality'].includes(k) ? -1 : 1) }; renderItems(r, st); });
  const m = app.querySelector('#itmore'); if (m) m.onclick = () => { ui.itlimit = lim + 100; renderItems(r, st); };
}

let lastChar = null;
function renderStart(readyBooks) {
  pill.hidden = true;
  const saved = JSON.parse(localStorage.getItem('codex-bookmark') || 'null');
  let pick = saved && readyBooks.includes(saved.book) ? saved.book : null;
  const draw = () => {
    const book = pick ? BOOKS[pick - 1] : null;
    app.innerHTML = `
    <section class="hero start">
      <div class="eyebrow">System message · spoiler shield active</div>
      <h1>Where are you in the dungeon, crawler?</h1>
      <p>Tell the System which book you're on and, if you like, which chapter. You'll get every named crawler, pet and NPC met up to that point, with the gear, skills and loot they had right then. Nothing past your bookmark is even downloaded.</p>
      <div class="sysline"><span>▣</span><span>Pick a loot box. Any loot box.</span></div>
    </section>
    <form class="panel startform" id="startform" aria-label="Choose your bookmark">
      <div class="label">1 · Book</div>
      <div class="books">${BOOKS.map((b) => `<button type="button" class="book" data-book="${b.n}" aria-pressed="${b.n === pick}" ${b.ready ? '' : 'disabled title="Not extracted yet"'}><small>BOOK ${b.n}</small><span>${esc(b.title)}</span></button>`).join('')}</div>
      <div class="chrow">
        <div class="field"><label class="label" for="startch">2 · Chapter <span style="font-weight:400;text-transform:none">(optional, blank = end of book)</span></label>
          <div style="display:flex;align-items:center;gap:10px"><input id="startch" class="input mono" type="number" min="1" ${book ? `max="${book.chapters}"` : 'disabled'} value="${saved && saved.book === pick && saved.ch ? saved.ch : ''}" placeholder="End" style="width:130px"><span class="muted" style="font-size:13px">${book ? `of ${book.chapters}` : 'pick a book first'}</span></div></div>
        <button type="submit" class="btn primary" ${pick ? '' : 'disabled'}>Show characters →</button>
      </div>
      ${saved && readyBooks.includes(saved.book) ? `<p class="muted" style="margin:16px 0 0;font-size:13px">Last time: <a href="${href(saved.book, saved.ch)}">Book ${saved.book}, ${saved.ch ? 'Chapter ' + saved.ch : 'end of book'}</a></p>` : ''}
    </form>`;
    app.querySelectorAll('.book').forEach((b) => b.onclick = () => { pick = +b.dataset.book; draw(); app.querySelector('#startch').focus(); });
    app.querySelector('#startform').onsubmit = (e) => {
      e.preventDefault();
      if (!pick) return;
      const v = app.querySelector('#startch').value;
      const n = v === '' ? null : Math.max(1, Math.min(BOOKS[pick - 1].chapters, +v || 1));
      location.hash = href(pick, n);
    };
  };
  draw();
}

async function render() {
  const r = parseRoute();
  const readyBooks = BOOKS.filter((b) => b.ready).map((b) => b.n);
  if (!r.book) return renderStart(readyBooks);
  r.book = Math.max(1, Math.min(BOOKS.length, r.book));
  if (r.ch) r.ch = Math.max(1, Math.min(BOOKS[r.book - 1].chapters, r.ch));
  localStorage.setItem('codex-bookmark', JSON.stringify({ book: r.book, ch: r.ch }));
  if (r.char !== lastChar) { ui.iq = ''; ui.icat = 'All'; ui.sel = null; lastChar = r.char; }
  document.title = 'Crawler Codex';
  pill.hidden = false;
  pill.innerHTML = `<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2h10v12l-5-3-5 3z" fill="none" stroke="#F5B83D" stroke-width="1.5"/></svg><span>Book ${r.book} · ${r.ch ? 'Ch ' + r.ch : 'end'}</span><a href="#/">Change</a>`;
  const want = readyBooks.filter((n) => n <= r.book);
  const datas = await Promise.all(want.map(loadBook));
  const st = fold(datas, r.book, r.ch);
  if (r.item) renderItem(r, st, await Promise.all(want.map(loadMentions)), want);
  else if (r.items) renderItems(r, st);
  else if (r.char) renderChar(r, st); else renderHome(r, st);
}

async function start() {
  try {
    BOOKS = await fetch('data/books.json').then((x) => x.json());
  } catch (err) {
    app.innerHTML = `<p class="empty">Couldn't load the data (${esc(err.message)}).</p>`;
    return;
  }
  window.addEventListener('hashchange', () => { render().then(() => window.scrollTo(0, 0)); });
  render().catch((err) => { app.innerHTML = `<p class="empty">Something went wrong: ${esc(err.message)}</p>`; });
}
start();

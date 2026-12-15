// Crawler Codex — spoiler-safe character tracker. No framework, no build step.
// Data: data/books.json + data/bNN.json (one self-contained file per book).
// The page only fetches book files up to the reader's bookmark.

import { importBooks, loadedBooks, forgetBooks, findWording } from './epub.js';

const app = document.getElementById('app');
const pill = document.getElementById('bookmark-pill');
const cache = new Map();
let BOOKS = [];
const ui = { kind: 'All', q: '', sort: 'debut', showGone: true, limit: 60, iq: '', icat: 'All', ishowGone: false, sel: null };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = (s) => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const at = (p) => (p ? `B${p.b} · Ch ${p.ch}` : '—');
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

async function loadBook(n) {
  if (!cache.has(n)) cache.set(n, fetch(`data/b${String(n).padStart(2, '0')}.json`).then((r) => { if (!r.ok) throw new Error(`book ${n}: ${r.status}`); return r.json(); }));
  return cache.get(n);
}

// Route: #/b3/c12/carl?tab=inventory   ·   #/b3/end   ·   #/
function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const r = { book: null, ch: null, char: null, tab: new URLSearchParams(qs || '').get('tab') || 'overview' };
  for (const p of parts) {
    if (/^b\d+$/.test(p)) r.book = +p.slice(1);
    else if (/^c\d+$/.test(p)) r.ch = +p.slice(1);
    else if (p === 'end') r.ch = null;
    else r.char = decodeURIComponent(p);
  }
  return r;
}
const href = (book, ch, char, tab) => `#/b${book}/${ch ? 'c' + ch : 'end'}${char ? '/' + encodeURIComponent(char) : ''}${tab && tab !== 'overview' ? '?tab=' + tab : ''}`;

// Fold every event up to the bookmark into per-character state.
function fold(datas, book, ch) {
  const chars = new Map();
  const catalog = new Map();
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
          break;
        }
        case 'box': {
          const k = slug(e.name);
          const it = c.inv.get(k) || { id: k, name: e.name, qty: 0, first: p, last: p, hist: [], box: true };
          it.qty += e.opened ? -1 : 1; if (it.qty < 0) it.qty = 0; it.last = p;
          it.hist.push({ p, qty: e.opened ? -1 : 1, how: e.opened ? 'opened' : 'received' });
          c.inv.set(k, it);
          break;
        }
        case 'equip': c.equip[e.slot] = { item: e.item, p }; break;
        case 'unequip': if (c.equip[e.slot]?.item === e.item) delete c.equip[e.slot]; break;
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
          if (/^died|dead|killed/i.test(e.value)) c.dead = p;
          else if (/^(alive|revived|resurrected)/i.test(e.value)) c.dead = null;
          break;
      }
    }
  }
  return { chars, catalog };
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
    <div class="eyebrow">Spoiler-safe · only what's happened by your bookmark</div>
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
      <div><h2 style="font-size:26px">${list.length} characters known</h2><span class="muted" style="font-size:13px">Every named crawler, pet and NPC met so far.</span></div>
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
      <a class="card ${c.dead ? 'gone' : ''}" href="${href(r.book, r.ch, c.id)}">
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
  const sel = ui.sel && c.inv.get(ui.sel);
  const def = sel && st.catalog.get(sel.id);
  return `<section class="panel" aria-labelledby="inv" style="display:flex;flex-direction:column;gap:12px">
    <div class="bar"><h2 id="inv" style="margin:0">Inventory <span class="mono muted" style="font-size:14px">${rows.length} of ${items.length}</span></h2>
      <label class="check"><input type="checkbox" id="igone" ${ui.ishowGone ? 'checked' : ''}> Show used / lost items</label></div>
    <div class="search"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="none" stroke="#A39E95" stroke-width="1.6"/><path d="M12 12l4 4" stroke="#A39E95" stroke-width="1.6"/></svg>
      <label class="sr" for="iq">Search inventory</label><input id="iq" class="input" type="search" placeholder="Search items, e.g. potion, scroll, box…" value="${esc(ui.iq)}"></div>
    <div class="controls">${cats.map((k) => `<button type="button" class="chip" data-icat="${esc(k)}" aria-pressed="${ui.icat === k}">${esc(k)}</button>`).join('')}</div>
    ${rows.length ? `<div class="tablebox"><table><thead><tr><th>ITEM</th><th>TYPE</th><th class="num">QTY</th><th>FIRST GOT</th><th>LAST CHANGE</th></tr></thead><tbody>
      ${rows.map((it) => `<tr class="${it.qty > 0 ? '' : 'gone'} ${ui.sel === it.id ? 'sel' : ''}">
        <td><button type="button" class="itembtn" data-item="${esc(it.id)}" style="color:${RARITY[itemRarity(it, st.catalog)] || 'var(--text)'}">${esc(it.name)}</button></td>
        <td style="color:var(--text2)">${esc(itemCat(it, st.catalog))}</td><td class="num">${it.qty.toLocaleString('en')}</td>
        <td class="when">${at(it.first)}</td><td class="when">${at(it.last)}</td></tr>`).join('')}
      </tbody></table></div>` : `<p class="empty">${items.length ? 'Nothing matches.' : 'No items recorded for this character yet.'}</p>`}
    ${sel ? `<div class="detail"><div>
        <h3 style="color:${RARITY[itemRarity(sel, st.catalog)] || 'var(--text)'}">${esc(sel.name)}</h3>
        <span class="muted" style="font-size:13px">${esc([itemRarity(sel, st.catalog), itemCat(sel, st.catalog)].filter(Boolean).join(' · '))} · held ×${sel.qty}</span>
        <div class="label" style="font-size:11px;margin-top:6px">What it does</div>
        <div style="color:var(--text2)">${def?.summary ? esc(def.summary) : 'No summary yet.'}</div>
        ${def ? `<div class="muted" style="font-size:12px">First described ${at(def.first)}.</div>` : ''}
        <div class="label" style="font-size:11px;margin-top:6px">In the book</div>
        <div class="wording" data-name="${esc(sel.name)}" data-b="${(def?.first || sel.first).b}" data-ch="${(def?.first || sel.first).ch}"></div>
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
  const tabs = [['overview', 'Overview'], ['inventory', 'Inventory'], ['skills', 'Skills & spells'], ['quests', `Quests & perks (${c.quests.size + c.benefits.size})`], ['achievements', `Achievements (${c.ach.length})`], ['history', 'History']];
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
  const equipped = `<section class="panel"><h2>Equipped</h2>${slots.length ? `<div class="slots">${slots.map(([s, v]) => `<div class="slot"><small>${esc(s)}</small><span>${esc(v.item)}</span><div class="muted" style="font-size:12px">since ${at(v.p)}</div></div>`).join('')}</div>` : '<p class="empty">No gear recorded as worn.</p>'}</section>`;
  const skills = `<section class="panel"><h2>Skills</h2>${skillRows(c.skills, 'No skills recorded yet.')}</section>`;
  const spells = `<section class="panel"><h2>Spells</h2>${skillRows(c.spells, 'No spells recorded yet.')}</section>`;
  const ach = `<section class="panel"><h2>Achievements</h2>${c.ach.length ? `<div class="ach">${c.ach.map((a) => `<div style="flex-direction:column"><div style="display:flex;justify-content:space-between;gap:10px"><span>${esc(a.name)}</span><small>${at(a.p)}</small></div><div class="wording" data-name="${esc(a.name)}" data-b="${a.p.b}" data-ch="${a.p.ch}" data-quiet="1"></div></div>`).join('')}</div>` : '<p class="empty">None recorded yet.</p>'}</section>`;
  const recent = c.log.slice().reverse();
  const history = (n) => `<section class="panel"><h2>${n ? 'Latest changes' : 'Everything, newest first'}</h2>${recent.length ? `<div class="log">${(n ? recent.slice(0, n) : recent).map((e) => `<div><span class="at">${at({ b: e.b, ch: e.ch })}</span><span class="k" style="color:${KIND_COLORS[e.t] || 'var(--muted)'}">${esc(e.t)}</span><span>${esc(logText(e))}</span></div>`).join('')}</div>` : '<p class="empty">Nothing recorded yet.</p>'}</section>`;

  let body;
  if (tab === 'overview') body = `<div class="cols"><div class="side">${progress}${equipped}${skills}${c.spells.size ? spells : ''}</div><div class="mainc">${inventoryPanel(c, st, r)}${history(12)}</div></div>`;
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
  const cl = app.querySelector('#isclose'); if (cl) cl.onclick = () => { ui.sel = null; rer(); };
  fillWording();
}

let lastChar = null;
async function render() {
  if (/^#\/books/.test(location.hash)) return renderBooks();
  const r = parseRoute();
  const readyBooks = BOOKS.filter((b) => b.ready).map((b) => b.n);
  if (!r.book) {
    const saved = JSON.parse(localStorage.getItem('codex-bookmark') || 'null');
    const book = saved && readyBooks.includes(saved.book) ? saved.book : readyBooks[0] || 1;
    location.replace(href(book, saved?.book === book ? saved.ch : null));
    return;
  }
  r.book = Math.max(1, Math.min(BOOKS.length, r.book));
  if (r.ch) r.ch = Math.max(1, Math.min(BOOKS[r.book - 1].chapters, r.ch));
  localStorage.setItem('codex-bookmark', JSON.stringify({ book: r.book, ch: r.ch }));
  if (r.char !== lastChar) { ui.iq = ''; ui.icat = 'All'; ui.sel = null; lastChar = r.char; }
  pill.hidden = false;
  pill.innerHTML = `<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2h10v12l-5-3-5 3z" fill="none" stroke="#F5B83D" stroke-width="1.5"/></svg><span>Book ${r.book} · ${r.ch ? 'Ch ' + r.ch : 'end'}</span><a href="${href(r.book, r.ch)}">Change</a>`;
  const want = readyBooks.filter((n) => n <= r.book);
  const datas = await Promise.all(want.map(loadBook));
  const st = fold(datas, r.book, r.ch);
  if (r.char) renderChar(r, st); else renderHome(r, st);
}

async function fillWording() {
  const slots = [...app.querySelectorAll('.wording')];
  if (!slots.length) return;
  const have = await loadedBooks();
  for (const el of slots) {
    const b = +el.dataset.b, ch = +el.dataset.ch;
    if (!have[b]) {
      if (!el.dataset.quiet) el.innerHTML = `<p class="empty" style="font-size:13px">See the book's own wording here by loading your copy of Book ${b}. It's read on this device only. <a href="#/books">Load your books</a></p>`;
      continue;
    }
    const hit = await findWording(b, ch, el.dataset.name);
    if (hit) el.innerHTML = `<blockquote class="quote">${hit.text.map((t) => `<p>${esc(t)}</p>`).join('')}<footer>From your copy · B${b} · Ch ${hit.ch}</footer></blockquote>`;
    else if (!el.dataset.quiet) el.innerHTML = `<p class="empty" style="font-size:13px">Couldn't find it near B${b} · Ch ${ch} in your copy.</p>`;
  }
}

async function renderBooks() {
  pill.hidden = true;
  const have = await loadedBooks();
  app.innerHTML = `
  <section class="hero"><div class="eyebrow">Your books · stays on this device</div><h1>Use your own copy</h1>
    <p>Load your own EPUB files of the series to see the book's wording for items and achievements next to each entry. The files are read in your browser. Nothing is uploaded, and this site never stores or serves book text.</p></section>
  <section class="panel" style="display:flex;flex-direction:column;gap:14px">
    <label class="label" for="epubs">Choose EPUB files (all eight at once is fine)</label>
    <input id="epubs" type="file" accept=".epub,application/epub+zip" multiple class="input" style="padding:8px;height:auto">
    <p id="bstatus" class="muted" style="margin:0;font-size:14px" aria-live="polite"></p>
    <div class="ach">${BOOKS.map((b) => `<div><span>Book ${b.n}: ${esc(b.title)}</span><small>${have[b.n] ? '✓ loaded' : 'not loaded'}</small></div>`).join('')}</div>
    <div class="controls"><a class="btn" href="#/" style="display:inline-flex;align-items:center">Back to the tracker</a><button type="button" class="btn" id="forget">Forget my books</button></div>
    <p class="muted" style="margin:0;font-size:13px">Tip: name files like "03 - The Dungeon Anarchist's Cookbook.epub" if a book isn't recognised.</p>
  </section>`;
  const st = app.querySelector('#bstatus');
  app.querySelector('#epubs').onchange = async (e) => {
    try { await importBooks([...e.target.files], BOOKS.map((b) => b.title), (m) => { st.textContent = m; }); st.textContent = 'Done.'; renderBooks(); }
    catch (err) { st.textContent = `Couldn't read that file: ${err.message}`; }
  };
  app.querySelector('#forget').onclick = async () => { await forgetBooks(); renderBooks(); };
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

// "Use your own copy": read the reader's own EPUB files in the browser and pull out
// the system notices (the bold blocks that hold item and achievement descriptions).
// Nothing is uploaded; the extracted notices are kept in this browser's IndexedDB only.

const DB = 'codex-books', STORE = 'notices';

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function dbGet(key) { const d = await idb(); return new Promise((res) => { const q = d.transaction(STORE).objectStore(STORE).get(key); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); }); }
async function dbPut(key, val) { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(val, key); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
async function dbClear() { const d = await idb(); return new Promise((res) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).clear(); t.oncomplete = res; }); }

// Minimal ZIP reader (stored + deflate entries) using the browser's DecompressionStream.
async function unzip(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip/epub file');
  const n = v.getUint16(eocd + 10, true); let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const files = new Map();
  for (let i = 0; i < n; i++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true), elen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    files.set(name, { method, csize, local });
    p += 46 + nlen + elen + clen;
  }
  return {
    names: [...files.keys()],
    async text(name) {
      const f = files.get(name); if (!f) return null;
      const start = f.local + 30 + v.getUint16(f.local + 26, true) + v.getUint16(f.local + 28, true);
      const data = u8.subarray(start, start + f.csize);
      if (f.method === 0) return dec.decode(data);
      const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return dec.decode(await new Response(s).arrayBuffer());
    },
  };
}

const norm = (p) => { const out = []; for (const s of p.split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); } return out.join('/'); };
const BACK = /also by|patreon|facebook|one more|acknowledg|about the author|mailing list|copyright|dedication|contents|join the/i;
const BLOCKS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'LI', 'BLOCKQUOTE', 'TD']);

function boldClasses(css) {
  const out = new Set();
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(m[2])) for (const c of m[1].matchAll(/\.([\w-]+)/g)) out.add(c[1]);
  return out;
}

function blocksOf(doc, bold) {
  const out = [];
  const isBold = (el) => el.tagName === 'B' || el.tagName === 'STRONG' || [...el.classList].some((c) => bold.has(c));
  const walk = (el) => {
    const hasBlockChild = [...el.children].some((c) => BLOCKS.has(c.tagName));
    if (BLOCKS.has(el.tagName) && !hasBlockChild) {
      const text = el.textContent.replace(/[ \t ]+/g, ' ').trim();
      if (!text) return;
      let b = 0; const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t = tw.nextNode(); t; t = tw.nextNode()) { let e = t.parentElement, on = false; while (e && e !== el.parentElement) { if (isBold(e)) { on = true; break; } e = e.parentElement; } if (on) b += t.data.replace(/\s/g, '').length; }
      out.push({ text, sys: b >= 0.8 * text.replace(/\s/g, '').length, head: /^H[1-4]$/.test(el.tagName) });
      return;
    }
    for (const c of el.children) walk(c);
  };
  walk(doc.body || doc.documentElement);
  return out;
}

async function parseBook(file) {
  const z = await unzip(await file.arrayBuffer());
  const opfName = z.names.find((n) => n.endsWith('.opf'));
  const opf = await z.text(opfName);
  const base = opfName.includes('/') ? opfName.slice(0, opfName.lastIndexOf('/') + 1) : '';
  const title = (opf.match(/<dc:title[^>]*>([^<]+)</) || [])[1] || file.name;
  const items = {};
  for (const m of opf.matchAll(/<item\b[^>]*>/g)) { const id = (m[0].match(/\bid="([^"]+)"/) || [])[1], href = (m[0].match(/\bhref="([^"]+)"/) || [])[1]; if (id && href) items[id] = norm(base + decodeURIComponent(href)); }
  const spine = [...opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)].map((m) => items[m[1]]).filter(Boolean);
  let css = ''; for (const n of z.names) if (n.endsWith('.css')) css += await z.text(n);
  const bold = boldClasses(css);
  const chapters = []; let cur = null, stop = false;
  for (const name of spine) {
    if (stop) break;
    const html = await z.text(name); if (!html) continue;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    for (const blk of blocksOf(doc, bold)) {
      if (blk.head) {
        const t = blk.text.replace(/[\[\]\s]/g, '').replace(/^chapter/i, '');
        if (/^\d{1,3}$/.test(t)) { cur = { ch: +t, sys: [] }; chapters.push(cur); continue; }
        if (cur && BACK.test(blk.text)) { stop = true; break; }
        continue;
      }
      if (cur && blk.sys) cur.sys.push(blk.text);
    }
  }
  return { title, chapters };
}

export async function loadedBooks() { return (await dbGet('index')) || {}; }

// files: FileList of EPUBs. bookTitles: ["Dungeon Crawler Carl", ...] to match each file to a book number.
export async function importBooks(files, bookTitles, onProgress) {
  const index = await loadedBooks();
  const key = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const f of files) {
    onProgress?.(`Reading ${f.name}…`);
    const book = await parseBook(f);
    let n = +((f.name.match(/^(\d{1,2})\D/) || [])[1] || 0);
    if (!n) n = bookTitles.findIndex((t) => key(book.title).includes(key(t)) || key(f.name).includes(key(t))) + 1;
    if (!n) { onProgress?.(`Couldn't tell which book ${f.name} is; name it like "03 - Title.epub".`); continue; }
    await dbPut(`b${n}`, book.chapters);
    index[n] = { title: book.title, chapters: book.chapters.length };
    await dbPut('index', index);
  }
  onProgress?.('');
  return index;
}

export async function forgetBooks() { await dbClear(); }

// Find the notice(s) naming `name` near book b, chapter ch (searching forward a little).
export async function findWording(b, ch, name) {
  const chapters = await dbGet(`b${b}`); if (!chapters) return null;
  const needle = name.toLowerCase().replace(/[’']/g, "'");
  const fold = (s) => s.toLowerCase().replace(/[’']/g, "'");
  const order = [ch, ch + 1, ch - 1, ch + 2, ch + 3].filter((c) => c >= 1);
  for (const c of order) {
    const chap = chapters.find((x) => x.ch === c); if (!chap) continue;
    const i = chap.sys.findIndex((t) => fold(t).includes(needle));
    if (i < 0) continue;
    const out = [chap.sys[i]];
    // a short name line is usually followed by its description
    if (chap.sys[i].length < needle.length + 60 && chap.sys[i + 1]) out.push(chap.sys[i + 1]);
    return { ch: c, text: out };
  }
  return null;
}

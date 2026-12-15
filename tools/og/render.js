// Render the social card and app icons: node tools/og/render.js
// Writes site/assets/og.png (1200x630), icon-180.png and icon-512.png.
const path = require('path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..', '..');
const out = (f) => path.join(root, 'site', 'assets', f);
const ICON = (size) => `<html><body style="margin:0;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 30%,#2A2030,#0D0B10)">
  <svg width="${size * 0.72}" height="${size * 0.72}" viewBox="0 0 34 34" style="filter:drop-shadow(0 0 ${size / 20}px rgba(245,184,61,.7))"><path d="M10 2h14l8 8v14l-8 8H10l-8-8V10z" fill="#121014" stroke="#F5B83D" stroke-width="2.4"/><path d="M11 17h12M17 11v12" stroke="#F5B83D" stroke-width="2.4"/></svg></body></html>`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  await p.goto('file://' + path.join(__dirname, 'card.html'));
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(300);
  await p.screenshot({ path: out('og.png') });
  for (const s of [180, 512]) {
    const q = await b.newPage({ viewport: { width: s, height: s } });
    await q.setContent(ICON(s));
    await q.screenshot({ path: out(`icon-${s}.png`) });
  }
  await b.close();
})();

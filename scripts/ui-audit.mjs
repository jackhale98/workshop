// UI audit: every screen at phone and desktop sizes — overflow, small tap targets, small text, page length.
// Usage: node scripts/ui-audit.mjs [baseUrl]  (needs `vite preview` running). Screenshots in /tmp/ui-audit/.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const base = process.argv[2] ?? 'http://localhost:4173/play/';
const out = '/tmp/ui-audit'; mkdirSync(out, { recursive: true });
const SCREENS = ['Shop', 'Jobs', 'Lathe', 'Mill', 'Market', 'Binder', 'Paperwork'];
const b = await chromium.launch({ executablePath: process.env.PW_CHROME ?? '/usr/bin/google-chrome' });
for (const [vw, vh, tag] of [[390, 844, 'phone'], [1280, 860, 'desktop']]) {
  for (const mode of ['career', 'demo']) {
    const p = await b.newPage({ viewport: { width: vw, height: vh } });
    await p.goto(mode === 'demo' ? `${base}?demo=mill` : base);
    await p.waitForTimeout(1200);
    const go = async (name) => {
      const btn = p.locator('nav button', { hasText: name }).first();
      if (await btn.count()) { await btn.scrollIntoViewIfNeeded(); await btn.click(); }
    };
    for (const s of [...SCREENS, 'Settings']) {
      if (s === 'Settings') await p.locator('.settings-btn').click(); else await go(s);
      await p.waitForTimeout(500);
      const r = await p.evaluate(() => {
        const vw = innerWidth;
        const vis = (e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none'; };
        const small = [...document.querySelectorAll('button, a, select, input, [role=button]')].filter(vis)
          .map((e) => ({ e, r: e.getBoundingClientRect() })).filter(({ r }) => r.height < 32 || r.width < 32)
          .map(({ e, r }) => `${(e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 24)} ${Math.round(r.width)}×${Math.round(r.height)}`);
        const tiny = new Set();
        for (const e of document.querySelectorAll('body *')) {
          if (!vis(e) || !e.childNodes.length || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
          const fs = parseFloat(getComputedStyle(e).fontSize);
          if (fs < 10.5) tiny.add(`${e.textContent.trim().slice(0, 20)} ${fs}px`);
        }
        // SVG text: rendered size
        for (const t of document.querySelectorAll('svg text')) {
          const r = t.getBoundingClientRect(); if (r.height > 0 && r.height < 9) tiny.add(`svg:${t.textContent.trim().slice(0, 16)} ~${r.height.toFixed(0)}px`);
        }
        const wide = [...document.querySelectorAll('body *')].filter((e) => vis(e) && e.getBoundingClientRect().right > vw + 1 && !e.closest('nav')).slice(0, 5).map((e) => e.tagName + '.' + (e.className?.baseVal ?? e.className ?? '').toString().slice(0, 20));
        return { overflow: document.documentElement.scrollWidth > vw + 1, height: document.documentElement.scrollHeight, small: small.slice(0, 8), nSmall: small.length, tiny: [...tiny].slice(0, 6), nTiny: tiny.size, wide };
      });
      await p.screenshot({ path: `${out}/${tag}-${mode}-${s.toLowerCase()}.png`, fullPage: true });
      console.log(`${tag}/${mode}/${s}: h=${r.height}${r.overflow ? ' OVERFLOW' : ''} small=${r.nSmall} tiny=${r.nTiny}${r.wide.length ? ` wide=${r.wide.join(',')}` : ''}`);
      if (r.nSmall) console.log('   small:', r.small.join(' | '));
      if (r.nTiny) console.log('   tiny:', r.tiny.join(' | '));
    }
    await p.close();
  }
}
await b.close();

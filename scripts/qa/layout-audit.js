/**
 * Layout audit for the exported web build (npm run preview must be serving on :8081).
 *
 * For every screen at every width it:
 *  - grows the viewport until no scroll container is scrolling, then screenshots the whole screen;
 *  - finds overlapping elements by comparing bounding boxes of every visible "visual" element
 *    (text, svg, img, anything with a background, border or shadow) that is not an ancestor or
 *    descendant of the other;
 *  - finds horizontal overflow (page scroll width, elements past the viewport edge);
 *  - finds clipped text (content larger than its box under overflow hidden / line clamp);
 *  - finds charts (svg) wider than their container;
 *  - finds buttons and text covered by another element (elementFromPoint at their centre).
 *
 * Usage: node scripts/qa/layout-audit.js --out <dir> [--widths 360,390] [--scheme light|dark]
 *        [--text-scale 1.5] [--screens dashboard,reports]
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const BASE = args.base || 'http://localhost:8081';
const OUT = path.resolve(args.out || 'qa-out');
const WIDTHS = (args.widths || '360,390,430,768,1024,1440,1920').split(',').map(Number);
const SCHEME = args.scheme || 'light';
const TEXT_SCALE = Number(args['text-scale'] || 1);
const ONLY = args.screens ? new Set(args.screens.split(',')) : null;
const PASSCODE = '147258';

/** Screens reached by URL once signed in. `ids` are filled from the demo database. */
const APP_SCREENS = (ids) => [
  ['dashboard', '/'],
  ['payments', '/payments'],
  ['transactions', '/transactions'],
  ['business', '/business'],
  ['profile', '/profile'],
  ['accept-amount', '/accept'],
  ['accept-card', '/accept/card'],
  ['payment-live', `/payment/${ids.paid}`],
  ['transaction-detail', `/transactions/${ids.paid}`],
  ['receipt', `/receipt/${ids.paid}`],
  ['payment-success', `/payment-success/${ids.paid}`],
  ['tap-demo', '/tap-demo?amount=2000'],
  ['counter-qr', '/qr'],
  ['links', '/links'],
  ['link-new', '/links/new'],
  ['link-detail', `/links/${ids.link}`],
  ['branches', '/branches'],
  ['branch-new', '/branches/new'],
  ['branch-detail', '/branches/b-westlands'],
  ['team', '/team'],
  ['team-invite', '/team/invite'],
  ['team-roles', '/team/roles'],
  ['team-member', '/team/e-grace'],
  ['devices', '/devices'],
  ['settlements', '/settlements'],
  ['settlement-accounts', '/settlements/accounts'],
  ['settlement-detail', `/settlements/${ids.settlement}`],
  ['reconciliation', '/reconciliation'],
  ['recon-exception', '/reconciliation/x-amount'],
  ['reports', '/reports'],
  ['business-profile', '/business-profile'],
  ['verification', '/verification'],
  ['payment-methods', '/payment-methods'],
  ['notifications', '/notifications'],
  ['notification-settings', '/notification-settings'],
  ['setup', '/setup'],
];

/** Runs in the page: returns every layout problem on the visible screen. */
function auditInPage() {
  const vw = window.innerWidth;
  const all = [...document.body.querySelectorAll('*')];
  const visible = (el) => {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 2 && r.height >= 2;
  };
  const inSvg = (el) => el.ownerSVGElement != null;
  const hasOwnText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
  const isVisual = (el) => {
    if (inSvg(el)) return false;
    if (el.tagName === 'svg' || el.tagName === 'IMG') return true;
    if (hasOwnText(el)) return true;
    const cs = getComputedStyle(el);
    const bg = cs.backgroundColor;
    const hasBg = bg && bg !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg);
    const hasBorder = ['Top', 'Right', 'Bottom', 'Left'].some((s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== 'none');
    const hasShadow = cs.boxShadow && cs.boxShadow !== 'none';
    return hasBg || hasBorder || hasShadow;
  };
  const describe = (el) => {
    const r = el.getBoundingClientRect();
    const text = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    const pos = getComputedStyle(el).position;
    return `${el.tagName.toLowerCase()}${el.getAttribute('role') ? `[${el.getAttribute('role')}]` : ''}${pos === 'absolute' || pos === 'fixed' ? `(${pos})` : ''} "${text}" @${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`;
  };
  // Modal sheets and dialogs are deliberate layers above the page; audit them only when open.
  const els = all.filter((el) => visible(el) && isVisual(el));
  const rects = els.map((el) => el.getBoundingClientRect());

  const overlaps = [];
  for (let i = 0; i < els.length; i++) {
    for (let j = i + 1; j < els.length; j++) {
      const a = rects[i];
      const b = rects[j];
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w <= 1 || h <= 1) continue;
      if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
      overlaps.push(`${describe(els[i])}  ×  ${describe(els[j])}`);
    }
  }

  const docOverflow = document.documentElement.scrollWidth - vw;
  const horizontal = [];
  const insideHScroller = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 1) return p;
    }
    return null;
  };
  const hScrollers = new Set();
  for (let i = 0; i < els.length; i++) {
    const r = rects[i];
    if (r.right > vw + 1 || r.left < -1) {
      const sc = insideHScroller(els[i]);
      if (sc) hScrollers.add(describe(sc));
      else horizontal.push(describe(els[i]));
    }
  }

  const clipped = [];
  for (const el of els) {
    if (!hasOwnText(el)) continue;
    const cs = getComputedStyle(el);
    const clips = cs.overflow !== 'visible' || cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none';
    if (clips && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2)) clipped.push(describe(el));
  }
  // Content spilling out of a parent that clips it.
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX === 'hidden' || cs.overflowY === 'hidden' || cs.overflow === 'hidden') {
        const pr = p.getBoundingClientRect();
        const r = rects[i];
        if (r.right > pr.right + 1 || r.left < pr.left - 1 || r.bottom > pr.bottom + 1 || r.top < pr.top - 1) clipped.push(`${describe(el)} cut by ${describe(p)}`);
        break;
      }
      if (cs.overflowY === 'auto' || cs.overflowY === 'scroll' || cs.overflowX === 'auto' || cs.overflowX === 'scroll') break;
    }
  }

  const charts = [];
  for (const svg of document.querySelectorAll('svg')) {
    if (!visible(svg) || !svg.parentElement) continue;
    const r = svg.getBoundingClientRect();
    const pr = svg.parentElement.getBoundingClientRect();
    if (r.width > pr.width + 1 || r.right > pr.right + 1) charts.push(describe(svg));
  }

  const covered = [];
  const targets = all.filter((el) => visible(el) && (['button', 'tab', 'link', 'switch', 'checkbox'].includes(el.getAttribute('role')) || hasOwnText(el)));
  for (const el of targets) {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > vw || y > window.innerHeight) continue;
    const hit = document.elementFromPoint(x, y);
    if (!hit || hit === el || el.contains(hit) || hit.contains(el)) continue;
    // Text inside a pressable: the pressable (an ancestor) may legitimately receive the hit.
    if (hit.closest('[role="button"],[role="tab"],[role="link"]') === el.closest('[role="button"],[role="tab"],[role="link"]') && el.closest('[role="button"],[role="tab"],[role="link"]')) continue;
    covered.push(`${describe(el)} covered by ${describe(hit)}`);
  }

  return { overlaps, horizontal: { docOverflow, elements: horizontal, scrollers: [...hScrollers] }, clipped: [...new Set(clipped)], charts, covered };
}

async function fitViewport(page, width) {
  let height = 900;
  for (let i = 0; i < 4; i++) {
    const extra = await page.evaluate(() => {
      let max = 0;
      for (const el of document.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.checkVisibility() && el.scrollHeight > el.clientHeight + 2) max = Math.max(max, el.scrollHeight - el.clientHeight);
      }
      return max;
    });
    if (extra <= 2) break;
    height = Math.min(12000, height + extra + 8);
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);
  }
  return height;
}

async function scaleText(page) {
  if (TEXT_SCALE === 1) return;
  await page.evaluate((s) => {
    for (const el of document.body.querySelectorAll('*')) {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      if (el.dataset.scaled) continue;
      // Text that does not scale on a device: icon-font glyphs (vector icons never scale) and text
      // rendered with allowFontScaling={false} (AppText marks it data-noscale).
      if (el.closest('[data-noscale]')) continue;
      const cs = getComputedStyle(el);
      if (/ionicons/i.test(cs.fontFamily)) continue;
      el.style.fontSize = `${parseFloat(cs.fontSize) * s}px`;
      if (cs.lineHeight !== 'normal') el.style.lineHeight = `${parseFloat(cs.lineHeight) * s}px`;
      el.dataset.scaled = '1';
    }
  }, TEXT_SCALE);
  await page.waitForTimeout(400);
}

async function settle(page) {
  await page.waitForTimeout(1800);
  await page.evaluate(() => document.fonts && document.fonts.ready);
}

async function unlockIfLocked(page) {
  if (await page.getByText('Enter your passcode').count()) {
    for (const d of PASSCODE) await page.getByText(d, { exact: true }).first().click();
    await page.waitForTimeout(2000);
  }
}

async function go(page, url) {
  await page.evaluate((u) => {
    history.pushState({}, '', u);
    window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }, url);
}

async function clickVisible(page, text) {
  await page.getByText(text, { exact: true }).locator('visible=true').last().click({ timeout: 8000 });
}

async function run() {
  const browser = await chromium.launch();
  const summary = [];
  for (const width of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: SCHEME, reducedMotion: 'reduce' });
    // Audit the pages themselves: mark the one-time Tap to Pay demo notice as already seen.
    await ctx.addInitScript(() => {
      if (!localStorage.getItem('welipa.tapdemo')) localStorage.setItem('welipa.tapdemo', JSON.stringify({ state: { items: [], noticeSeen: true }, version: 0 }));
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
    const dir = path.join(OUT, SCHEME + (TEXT_SCALE !== 1 ? `-text${TEXT_SCALE}` : ''), String(width));
    fs.mkdirSync(dir, { recursive: true });

    const record = async (name) => {
      if (ONLY && !ONLY.has(name)) return;
      await settle(page);
      await scaleText(page);
      const h = await fitViewport(page, width);
      await scaleText(page);
      const res = await page.evaluate(auditInPage);
      await page.screenshot({ path: path.join(dir, `${name}.png`) });
      await page.setViewportSize({ width, height: 900 });
      const counts = { overlaps: res.overlaps.length, hscroll: res.horizontal.elements.length + (res.horizontal.docOverflow > 1 ? 1 : 0), clipped: res.clipped.length, charts: res.charts.length, covered: res.covered.length };
      summary.push({ scheme: SCHEME, textScale: TEXT_SCALE, width, screen: name, height: h, ...counts, details: res });
      const bad = Object.entries(counts).filter(([, v]) => v > 0).map(([k, v]) => `${k}=${v}`).join(' ');
      console.log(`${width}\t${name}\t${bad || 'clean'}`);
    };

    // Signed-out screens.
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await record('welcome');
    await clickVisible(page, 'Sign in');
    await record('sign-in-phone');
    // Demo sign-in. Retried from a fresh load: under heavy CPU load the first attempt can time out.
    for (let attempt = 1; ; attempt++) {
      try {
        if (attempt === 1) await page.goBack();
        else await page.goto(BASE + '/', { waitUntil: 'networkidle' });
        await page.waitForTimeout(800);
        // The stack can keep a hidden copy of the welcome screen; click the visible one.
        await page.getByText(/Skip sign-in as demo owner/).locator('visible=true').first().click({ timeout: 20000 });
        break;
      } catch (e) {
        if (attempt >= 3) throw e;
        console.log(`${width}\tsign-in retry ${attempt}`);
      }
    }
    await page.waitForTimeout(2000);
    await unlockIfLocked(page);
    // Lock screen.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    await record('unlock');
    await unlockIfLocked(page);

    const ids = await page.evaluate(() => {
      const db = JSON.parse(localStorage.getItem('welipa-business.mockdb.v1') || '{}');
      const paid = (db.payments || []).find((p) => p.status === 'SUCCESSFUL' && p.method === 'MOBILE_MONEY' && p.verification && p.verification.verified);
      return { paid: paid && paid.id, settlement: db.settlements && db.settlements[0] && db.settlements[0].id, link: (db.links || []).find((l) => l.status === 'ACTIVE')?.id };
    });

    for (const [name, url] of APP_SCREENS(ids)) {
      if (ONLY && !ONLY.has(name) && !(name === 'accept-amount' && (ONLY.has('accept-method') || ONLY.has('accept-mobile') || ONLY.has('accept-qr')))) continue;
      await go(page, url);
      await record(name);
      if (name === 'accept-amount') {
        for (const k of ['2', '5', '00']) await clickVisible(page, k);
        await clickVisible(page, 'Continue');
        await record('accept-method');
        await clickVisible(page, 'Mobile money');
        await record('accept-mobile');
        await page.goBack();
        await page.waitForTimeout(600);
      }
    }
    if (errors.length) console.log(`${width}\tpage errors: ${errors.slice(0, 3).join(' | ')}`);
    await ctx.close();
  }
  await browser.close();
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `audit-${SCHEME}${TEXT_SCALE !== 1 ? `-text${TEXT_SCALE}` : ''}-${WIDTHS.join('_')}.json`);
  fs.writeFileSync(file, JSON.stringify(summary, null, 1));
  const totals = summary.reduce((a, s) => ({ overlaps: a.overlaps + s.overlaps, hscroll: a.hscroll + s.hscroll, clipped: a.clipped + s.clipped, charts: a.charts + s.charts, covered: a.covered + s.covered }), { overlaps: 0, hscroll: 0, clipped: 0, charts: 0, covered: 0 });
  console.log('TOTALS', JSON.stringify(totals), '→', file);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});

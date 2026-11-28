/**
 * Menu fit matrix (task 5 requirement 6): every tab at 320-1080px wide and
 * 320-810px tall must fit without overflow, with the close (X) visible and
 * every tap target >= 44px.
 *
 * Usage: npm run dev && node tools/menufit.cjs
 * Env: BASE_URL, CHROME_PATH, SHOTS=0.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const chromePath = CHROME_CANDIDATES.find((c) => fs.existsSync(c));
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5199';
const SHOTS = process.env.SHOTS !== '0';
const OUT = path.join(__dirname, 'shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const VIEWPORTS = [
  [320, 568],
  [360, 640],
  [390, 844],
  [430, 810],
  [320, 320],
  [568, 320],
  [640, 360],
  [810, 320],
  [810, 810],
  [1080, 810],
  [1080, 400],
];

let failures = 0;
function report(label, ok, detail) {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${label} | ${detail}`);
}

(async () => {
  if (!chromePath) {
    console.error('No Chrome/Edge binary found. Set CHROME_PATH.');
    process.exit(1);
  }
  if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: chromePath,
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
  });

  for (const [w, h] of VIEWPORTS) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
    await sleep(3400);
    const gated = await page.evaluate(() => {
      const g = document.getElementById('park-orientation-gate');
      return !!g && !g.hidden && getComputedStyle(g).display !== 'none';
    });
    if (gated) {
      await page.click('[data-orientation-allow]');
      await sleep(250);
    }
    await page.evaluate(() => window.__parkMenu && window.__parkMenu.open('levels'));
    await sleep(350);

    for (const tab of ['Bölümler', 'Garaj', 'Ayarlar']) {
      await page.evaluate((label) => {
        const el = [...document.querySelectorAll('.park-tab')].find((t) => t.textContent.trim() === label);
        el && el.click();
      }, tab);
      await sleep(tab === 'Garaj' ? 1300 : 250);
      const m = await page.evaluate(() => {
        const panel = document.querySelector('.park-menu__panel');
        const close = document.querySelector('.park-menu__close');
        const body = document.querySelector('.park-menu__body');
        const pr = panel.getBoundingClientRect();
        const cr = close.getBoundingClientRect();
        const br = body.getBoundingClientRect();
        const taps = [...document.querySelectorAll('.park-tab, .park-setting .park-toggle, .park-menu__close, .park-level, .garage__select, .garage__nav, .garage__swatch, .park-reset')]
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { w: r.width, h: r.height };
          })
          .filter((t) => t.w > 0 && t.h > 0);
        return {
          panel: { left: pr.left, top: pr.top, right: pr.right, bottom: pr.bottom },
          close: { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom, w: cr.width, h: cr.height },
          body: { left: br.left, right: br.right, top: br.top, bottom: br.bottom },
          pageScroll: document.documentElement.scrollWidth,
          bodyOverflowX: body.scrollWidth > body.clientWidth + 1,
          taps,
        };
      });
      const tag = `${w}x${h} ${tab}`;
      report(
        `${tag} panel fits`,
        m.panel.left >= -1 && m.panel.top >= -1 && m.panel.right <= w + 1 && m.panel.bottom <= h + 1,
        JSON.stringify(m.panel),
      );
      report(
        `${tag} close visible+44`,
        m.close.w >= 43.5 && m.close.h >= 43.5 && m.close.left >= -1 && m.close.right <= w + 1 && m.close.top >= -1 && m.close.bottom <= h + 1,
        JSON.stringify(m.close),
      );
      report(`${tag} no page scroll`, m.pageScroll <= w + 1, `${m.pageScroll} > ${w}`);
      report(`${tag} no horizontal overflow`, !m.bodyOverflowX, `overflowX=${m.bodyOverflowX}`);
      const small = m.taps.filter((t) => t.w < 43.5 || t.h < 43.5);
      report(`${tag} tap targets >= 44`, small.length === 0, small.length ? JSON.stringify(small.slice(0, 3)) : `${m.taps.length} targets`);
      const wantShot = SHOTS && tab === 'Bölümler' && [[320, 568], [810, 320], [1080, 400]].some(([a, b]) => a === w && b === h);
      if (wantShot) {
        await page.screenshot({ path: path.join(OUT, `menufit_${w}x${h}_${tab}.png`) });
      }
    }
    await page.close();
  }

  await browser.close();
  console.log(`\nMENUFIT ${failures === 0 ? 'PASS' : 'FAIL'} — ${failures} issue(s)`);
  if (failures) process.exitCode = 1;
})();

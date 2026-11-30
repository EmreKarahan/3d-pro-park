/**
 * Language picker on a 360px-tall landscape phone (task 4 acceptance).
 *
 * Measures the picker row and both buttons, checks nothing overlaps the sticky
 * reset bar, and saves a screenshot in each language.
 *
 * Usage: npm run dev && node tools/i18n-small.cjs
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5911';
const OUT = path.join(__dirname, 'shots', 'i18n');
const SHOTS = process.env.SHOTS !== '0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
};

const MEASURE = () => {
  const row = document.querySelector('.park-setting--lang');
  const buttons = [...document.querySelectorAll('.park-lang')];
  const bar = document.querySelector('.park-settings__bar');
  const body = document.querySelector('.park-menu__body');
  const r = (el) => {
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { top: +b.top.toFixed(1), bottom: +b.bottom.toFixed(1), h: +b.height.toFixed(1), w: +b.width.toFixed(1) };
  };
  const bodyRect = body?.getBoundingClientRect();
  return {
    row: r(row),
    buttons: buttons.map((b) => ({ lang: b.dataset.lang, label: b.textContent, ...r(b) })),
    bar: r(bar),
    body: bodyRect ? { top: +bodyRect.top.toFixed(1), bottom: +bodyRect.bottom.toFixed(1) } : null,
    pageScrollX: document.documentElement.scrollWidth > window.innerWidth,
  };
};

(async () => {
  if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 780, height: 360 } });
  await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
  await page.evaluate(() => {
    try {
      localStorage.removeItem('park.language');
    } catch {
      /* ignore */
    }
  });
  await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
  await sleep(4200);
  const gated = await page.evaluate(() => {
    const g = document.getElementById('park-orientation-gate');
    return !!g && !g.hidden && getComputedStyle(g).display !== 'none';
  });
  if (gated) {
    await page.click('[data-orientation-allow]');
    await sleep(250);
  }
  await page.evaluate(() => window.__parkMenu.open('settings'));
  await sleep(500);

  let m = await page.evaluate(MEASURE);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, 'picker_780x360_en.png') });
  record('row fits without scrolling', !!m.row && m.body && m.row.top >= m.body.top - 1 && m.row.bottom <= m.body.bottom + 1, JSON.stringify(m.row));
  record('two language buttons', m.buttons.length === 2, JSON.stringify(m.buttons.map((b) => b.label)));
  record(
    'every button >=44px and in view',
    m.buttons.every((b) => b.h >= 43.5 && b.top >= m.body.top - 1 && b.bottom <= m.body.bottom + 1),
    JSON.stringify(m.buttons),
  );
  record(
    'no overlap with the sticky reset bar',
    !!m.bar && m.buttons.every((b) => b.bottom <= m.bar.top + 1),
    `buttonsBottom=${Math.max(...m.buttons.map((b) => b.bottom))} barTop=${m.bar?.top}`,
  );
  record('no horizontal page scroll', !m.pageScrollX, String(m.pageScrollX));

  await page.click('.park-lang[data-lang="tr"]');
  await sleep(400);
  m = await page.evaluate(MEASURE);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, 'picker_780x360_tr.png') });
  record(
    'Turkish labels still fit after switch',
    m.buttons.every((b) => b.h >= 43.5 && b.w >= 43.5) && !m.pageScrollX,
    JSON.stringify(m.buttons.map((b) => `${b.label}:${b.w}x${b.h}`)),
  );

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nI18N-SMALL ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

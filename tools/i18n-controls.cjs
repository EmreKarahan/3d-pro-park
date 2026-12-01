/**
 * Fits check: on-screen control labels vs their button boxes, every language.
 *
 * The horn pad is a ~48px circle and the pedals are ~48px wide, so a long word
 * ("KLAXON", "BREMSE") silently overflows. This measures rendered text width
 * with the element's own font and fails on any overflow.
 *
 * Usage: npm run dev && node tools/i18n-controls.cjs
 */
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5911';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LANGUAGES = ['en', 'tr', 'de', 'fr'];
const VIEWPORTS = [
  { w: 360, h: 780 },
  { w: 874, h: 402 },
  { w: 320, h: 568 },
];

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
};

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  for (const language of LANGUAGES) {
    for (const viewport of VIEWPORTS) {
      const page = await browser.newPage({ viewport: { width: viewport.w, height: viewport.h } });
      await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
      await page.evaluate((lang) => localStorage.setItem('park.language', lang), language);
      await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
      await sleep(4000);
      const gated = await page.evaluate(() => {
        const g = document.getElementById('park-orientation-gate');
        return !!g && !g.hidden && getComputedStyle(g).display !== 'none';
      });
      if (gated) {
        await page.click('[data-orientation-allow]');
        await sleep(400);
        await page.evaluate(() => window.__parkWelcome.show());
        await sleep(250);
      }
      await page.click('.park-welcome__play');
      await sleep(650);
      await page.evaluate(() => document.querySelector('.park-level:not([disabled])').click());
      await sleep(1400);

      const measured = await page.evaluate(() => {
        const out = [];
        const selectors = [
          '[data-input="gas"]',
          '[data-input="brake"]',
          '[data-input="horn"]',
          '.park-input-gear',
        ];
        for (const selector of selectors) {
          for (const el of document.querySelectorAll(selector)) {
            const cs = getComputedStyle(el);
            if (cs.display === 'none') continue;
            const rect = el.getBoundingClientRect();
            const text = (el.textContent || '').trim();
            if (!text) continue;
            // Measure with the element's own font via a canvas.
            const canvas = document.createElement('canvas').getContext('2d');
            canvas.font = cs.font || `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            const textWidth = canvas.measureText(text).width;
            out.push({
              selector,
              text,
              boxW: +rect.width.toFixed(1),
              textW: +textWidth.toFixed(1),
              overflow: +(textWidth - rect.width).toFixed(1),
            });
          }
        }
        return out;
      });

      const overflowing = measured.filter((item) => item.overflow > 0.5);
      record(
        `${language} ${viewport.w}x${viewport.h}: control labels fit`,
        overflowing.length === 0,
        overflowing.length ? JSON.stringify(overflowing) : `${measured.length} labels`,
      );
      await page.close();
    }
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nI18N-CONTROLS ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

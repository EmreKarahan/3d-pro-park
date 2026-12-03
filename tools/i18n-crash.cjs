/**
 * Crash banner in both languages (task 2/4 evidence).
 *
 * Rams a barrier forwards in English, then in Turkish, and reports the banner
 * text plus a screenshot per language.
 *
 * Usage: npm run dev && node tools/i18n-crash.cjs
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

async function runCrash(browser, language, expected) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 560 } });
  await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
  await page.evaluate((lang) => {
    try {
      localStorage.setItem('park.language', lang);
    } catch {
      /* ignore */
    }
  }, language);
  await page.goto(`${BASE}/?level=level_001&debug=colliders`, { waitUntil: 'load' });
  await sleep(4300);
  await page.evaluate(() => {
    window.__parkMenu.close();
    // The welcome flow keeps the fixed-step loop stopped; remove the overlay
    // and start the loop directly so keyboard input reaches the gameplay
    // (same fix e128db7 applied to verify-road.cjs).
    document.querySelector('.park-welcome')?.remove();
    window.__parkEngine?.start();
  });
  await sleep(600);

  const banner = await page.evaluate(async () => {
    const s = window.__roadDebug.session.state;
    const level = window.__roadDebug.level;
    // Start just below the top barrier with the nose pointing at it.
    s.x = level.start.x;
    s.y = level.start.y;
    s.angle = -Math.PI / 2;
    s.speed = 0;
    const key = (k, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key: k }));
    key('w', true);
    for (let i = 0; i < 160; i += 1) {
      await new Promise((r) => setTimeout(r, 40));
      const node = document.getElementById('crash-warning');
      if (node && node.style.display === 'block') {
        key('w', false);
        return node.textContent;
      }
    }
    key('w', false);
    return null;
  });

  if (SHOTS) await page.screenshot({ path: path.join(OUT, `crash_${language}.png`) });
  record(`${language}: crash banner text`, banner === expected, JSON.stringify(banner));
  await page.close();
}

(async () => {
  if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  await runCrash(browser, 'en', 'You hit the barrier!');
  await runCrash(browser, 'tr', 'Bariyere çarptın!');
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nI18N-CRASH ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

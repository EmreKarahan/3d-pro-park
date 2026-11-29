/**
 * Lamp close-ups: renders the exact RoadCarFactory output (same object the
 * garage preview and the game use) from front/back with the brake and reverse
 * lamps off/on. Writes tools/shots/lamps/closeup_<model>_*.png
 *
 * Usage: npm run dev && node tools/lamp-closeup.cjs
 * Env: BASE_URL, CHROME_PATH, MODELS=sport, SHOTS=0.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5911';
const OUT = path.join(__dirname, 'shots', 'lamps');
const SHOTS = process.env.SHOTS !== '0';
const MODELS = (process.env.MODELS || 'sport,compact,suv4,suv2,pickup,truck').split(',').map((m) => m.trim());
const COLORS = {
  sport: '#d92b2b',
  compact: '#2ea44f',
  suv4: '#2563eb',
  suv2: '#f59e0b',
  pickup: '#12a4b8',
  truck: '#a855f7',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 980, height: 560 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    const t = m.text();
    if (t.includes('[road-car]')) console.log('  | ' + t);
  });
  await page.goto(`${BASE}/__lamps.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__lamps && window.__lamps.ready, null, { timeout: 30000 });

  for (const model of MODELS) {
    const color = COLORS[model] || '#cccccc';
    const shown = await page.evaluate(([m, c]) => window.__lamps.show(m, c, true), [model, color]);
    const views = [
      ['front_off', 'front', false, false, 1],
      ['front_on', 'front', true, false, 1],
      ['back_off', 'back', false, false, 1],
      ['back_brake', 'back', true, false, 1],
      ['back_reverse', 'back', false, true, 1],
      ['backtop_brake', 'backTop', true, false, 1],
      ['lamp_back_off', 'back', false, false, 2.1],
      ['lamp_back_brake', 'back', true, false, 2.1],
      ['lamp_back_reverse', 'back', false, true, 2.1],
      ['lamp_front_off', 'front', false, false, 1.8],
      ['lamp_front_brake', 'front', true, false, 1.8],
    ];
    for (const [name, view, brake, reverse, zoom] of views) {
      const data = await page.evaluate(
        ([v, b, r, z]) => window.__lamps.shot(v, b, r, z),
        [view, brake, reverse, zoom],
      );
      if (SHOTS) {
        fs.writeFileSync(
          path.join(OUT, `closeup_${model}_${name}.png`),
          Buffer.from(data.split(',')[1], 'base64'),
        );
      }
    }
    console.log(`OK | ${model} | size=${shown.size.map((v) => v.toFixed(2)).join('x')}`);
  }
  if (errors.length) console.log('PAGEERR | ' + errors[0]);
  await browser.close();
  console.log('LAMPS_CLOSEUP_DONE');
})();

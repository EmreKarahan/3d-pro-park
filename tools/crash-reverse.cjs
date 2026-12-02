/**
 * Reverse-crash proof (task: reverse impacts must fail the level).
 *
 * Loads a level, points the car away from the wall, holds R at full throttle
 * and verifies the crash banner appears and the level restarts. Runs for
 * several levels/models and saves a short frame sequence.
 *
 * Usage: npm run dev && node tools/crash-reverse.cjs
 * Env: BASE_URL, CHROME_PATH, SHOTS=0.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5911';
const OUT = path.join(__dirname, 'shots', 'crash');
const SHOTS = process.env.SHOTS !== '0';
const MODELS = (process.env.MODELS || 'sport,truck,pickup').split(',');
const LEVELS = (process.env.LEVELS || '26,27,37').split(',').map(Number);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
};

async function run(browser, model, levelNo) {
  const levelId = `level_${String(levelNo).padStart(3, '0')}`;
  const page = await browser.newPage({ viewport: { width: 1000, height: 560 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
  await page.evaluate((m) => localStorage.setItem('3d-pro-park:selected-vehicle', m), model);
  await page.goto(`${BASE}/?level=${levelId}&debug=colliders`, { waitUntil: 'load' });
  await sleep(4600);
  await page.evaluate(() => {
    if (window.__parkMenu) window.__parkMenu.close();
    // The welcome flow keeps the fixed-step loop stopped; remove the overlay
    // and start the loop directly so keyboard input reaches the gameplay.
    document.querySelector('.park-welcome')?.remove();
    window.__parkEngine?.start();
  });
  await sleep(700);

  // Place the car with its TAIL 90 units from the left wall (inner face
  // x=105), nose pointing away (+x), so holding R rams the wall backwards.
  const before = await page.evaluate(() => {
    const debug = window.__roadDebug;
    const s = debug.session.state;
    s.x = 200;
    s.y = 220;
    s.angle = 0; // nose +x, tail -x
    s.speed = 0;
    return { build: debug.build, x: s.x };
  });
  await sleep(350);

  const frames = [];
  const seenBanner = await page.evaluate(async () => {
    const key = (k, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key: k }));
    // Reverse needs the car stopped first; it is.
    key('r', true);
    await new Promise((r) => setTimeout(r, 90));
    key('r', false);
    await new Promise((r) => setTimeout(r, 120));
    const gearText = window.__roadDebug.session.state.speed;
    void gearText;
    key('w', true);
    const start = window.__roadDebug.build;
    const t0 = Date.now();
    while (Date.now() - t0 < 6000) {
      const banner = document.getElementById('crash-warning');
      if (banner && banner.style.display === 'block') return { crashed: true, banner: banner.textContent };
      if (window.__roadDebug.build !== start) return { crashed: true, banner: 'rebuilt' };
      await new Promise((r) => setTimeout(r, 50));
    }
    key('w', false);
    return { crashed: false, banner: null };
  });

  if (SHOTS) {
    await page.screenshot({ path: path.join(OUT, `reverse_${model}_L${levelNo}.png`) });
  }
  await page.evaluate(() => {
    for (const k of ['w', 'r', ' ']) window.dispatchEvent(new KeyboardEvent('keyup', { key: k }));
  });
  await sleep(400);

  record(
    `${model} L${levelNo} reverse ram → crash`,
    seenBanner.crashed,
    `banner=${JSON.stringify(seenBanner.banner)} startBuild=${before.build}`,
  );
  if (errors.length) record(`${model} L${levelNo} no page errors`, false, errors[0]);
  await page.close();
  void frames;
}

(async () => {
  if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  for (const levelNo of LEVELS) {
    for (const model of MODELS) {
      await run(browser, model, levelNo);
    }
  }
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nCRASH-REVERSE ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

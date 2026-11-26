/**
 * Road system runtime verification (system Chrome, no browser download).
 *
 * Covers the reference `tools/` checks end to end against the real app:
 * - val: every level loads; spawn is not already colliding (no crash banner on
 *   load) and the level exposes a live 2D vehicle state.
 * - idle: mover levels never crash while the player sits still for 15 s.
 * - shots: writes one top-down screenshot per level to `tools/shots/`.
 *
 * Usage:
 *   npm run dev            # terminal 1
 *   node tools/verify-road.cjs
 *
 * Overrides: BASE_URL, CHROME_PATH, SHOTS=0 (skip screenshots), ONLY=1,2,3.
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

const chromePath = CHROME_CANDIDATES.find((candidate) => fs.existsSync(candidate));
const base = process.env.BASE_URL || 'http://127.0.0.1:5199';
const wantShots = process.env.SHOTS !== '0';
const only = process.env.ONLY
  ? process.env.ONLY.split(',').map((value) => Number(value.trim()))
  : null;

function levelId(n) {
  return `level_${String(n).padStart(3, '0')}`;
}

(async () => {
  if (!chromePath) {
    console.error('No Chrome/Edge binary found. Set CHROME_PATH.');
    process.exit(1);
  }
  const browser = await chromium.launch({
    executablePath: chromePath,
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 620 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('404')) {
      errors.push(`console: ${message.text()}`);
    }
  });

  const shotDir = path.join(__dirname, 'shots');
  if (wantShots) fs.mkdirSync(shotDir, { recursive: true });

  const levels = only ?? Array.from({ length: 50 }, (_value, index) => index + 1);
  const failures = [];

  await page.goto(`${base}/?level=${levelId(levels[0])}`, { waitUntil: 'load' });
  await page.waitForTimeout(3000);
  await page.evaluate(() => window.__parkMenu?.close());

  for (const n of levels) {
    const id = levelId(n);
    const loaded = await page.evaluate(async (levelIdValue) => {
      const engine = window.__parkEngine;
      await engine.loadLevel(levelIdValue);
      return Boolean(engine.currentLevel);
    }, id);
    if (!loaded) {
      failures.push(`${id}: load failed`);
      continue;
    }
    await page.waitForTimeout(1200);
    await page.evaluate(() => window.__parkMenu?.close());

    // val: spawn must not be colliding right after load.
    const spawnCrash = await page.evaluate(
      () => document.getElementById('crash-warning')?.style.display === 'block',
    );
    if (spawnCrash) failures.push(`${id}: crash on load (phantom collider)`);

    const state = await page.evaluate(() => window.__parkEngine?.vehicleState ?? null);
    if (!state) failures.push(`${id}: no vehicle state`);

    if (wantShots) {
      // Top-down overview is camera mode 1 (cycle once from follow).
      await page.evaluate(() => window.__parkEngine?.cycleCameraMode());
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(shotDir, `${id}.png`) });
    }
  }

  // idle: sit still for 15 s on every mover level. List matches the reference
  // `idle.js` levels that contain traffic.
  const idleLevels = [10, 11, 13, 18, 20, 23, 24, 28, 29, 30, 33, 34, 35, 39, 40, 43, 44, 45, 46, 48, 49, 50];
  for (const n of idleLevels) {
    if (only && !only.includes(n)) continue;
    await page.evaluate((levelIdValue) => window.__parkEngine?.loadLevel(levelIdValue), levelId(n));
    await page.waitForTimeout(1500);
    const crashed = await page.evaluate(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15000));
      return document.getElementById('crash-warning')?.style.display === 'block';
    });
    if (crashed) failures.push(`${levelId(n)}: crashed while idle for 15 s`);
  }

  console.log(`levels checked: ${levels.length}`);
  console.log(`failures: ${JSON.stringify(failures)}`);
  console.log(`errors: ${JSON.stringify(errors)}`);
  if (wantShots) console.log(`screenshots: ${shotDir}`);
  await browser.close();
  process.exit(failures.length === 0 && errors.length === 0 ? 0 : 1);
})().catch((error) => {
  console.error('FATAL', error);
  process.exit(1);
});

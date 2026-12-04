/**
 * PWA + orientation verification (task 4).
 *
 * - manifest is served, parses, and satisfies the installable basics
 *   (name, icons 192/512 + maskable, display/start_url/orientation)
 * - portrait phone: rotate overlay is visible AND the game loop is stopped
 * - "Yine de dikey oyna": overlay hides and the game can run in portrait
 * - rotating to landscape hides the overlay and resumes
 * - tablets (short side >= 600px) never show the overlay
 *
 * Usage: npm run dev && node tools/orientation.cjs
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
const chromePath = CHROME_CANDIDATES.find((candidate) => fs.existsSync(candidate));
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5199';
const SHOTS = process.env.SHOTS !== '0';
const OUT = path.join(__dirname, 'shots');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
function record(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
}

async function state(page) {
  return page.evaluate(() => {
    const gate = document.getElementById('park-orientation-gate');
    const engine = window.__parkEngine;
    const hidden = !gate || gate.hidden || getComputedStyle(gate).display === 'none';
    return {
      gatePresent: !!gate,
      gateVisible: !hidden,
      gateTitle: gate ? gate.querySelector('.park-rotate-gate__title')?.textContent : null,
      running: engine ? engine.isRunning : null,
      portrait: matchMedia('(orientation: portrait)').matches,
      w: innerWidth,
      h: innerHeight,
    };
  });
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

  // --- manifest --------------------------------------------------------------
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const response = await page.goto(`${BASE}/manifest.webmanifest`, { waitUntil: 'load' });
    const text = await response.text();
    const manifest = JSON.parse(text);
    record('t4 manifest HTTP 200', response.status() === 200, `status=${response.status()}`);
    record(
      't4 manifest fields',
      manifest.name === 'Master Parking' &&
        manifest.short_name &&
        manifest.start_url &&
        manifest.theme_color &&
        manifest.background_color &&
        manifest.display === 'fullscreen' &&
        manifest.display_override?.includes('standalone') &&
        manifest.orientation === 'landscape',
      `display=${manifest.display} orientation=${manifest.orientation}`,
    );
    const sizes = manifest.icons.map((i) => `${i.sizes}:${i.purpose}`).join(', ');
    record(
      't4 manifest icons 192/512/maskable',
      manifest.icons.some((i) => i.sizes === '192x192') &&
        manifest.icons.some((i) => i.sizes === '512x512') &&
        manifest.icons.some((i) => i.purpose === 'maskable'),
      sizes,
    );
    const icon = await page.goto(`${BASE}/icons/icon-512.png`, { waitUntil: 'load' });
    record('t4 icons served', icon.status() === 200, `status=${icon.status()}`);
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    const linked = await page.evaluate(async () => {
      const link = document.querySelector('link[rel="manifest"]');
      if (!link) return { href: null, ok: false };
      const res = await fetch(link.href);
      return { href: link.getAttribute('href'), ok: res.ok };
    });
    record('t4 manifest linked from index.html', linked.ok, `href=${linked.href}`);
    await page.close();
  }

  // --- portrait phone -> gate + paused --------------------------------------
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
    await sleep(4200);
    let s = await state(page);
    record(
      't4 portrait phone shows rotate gate',
      s.gateVisible && s.portrait,
      `visible=${s.gateVisible} portrait=${s.portrait} title=${s.gateTitle}`,
    );
    record('t4 game paused while gate is up', s.running === false, `running=${s.running}`);
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'orientation_portrait_gate.png') });

    await page.click('[data-orientation-allow]');
    await sleep(500);
    const s2 = await state(page);
    record('t4 "Yine de dikey oyna" dismisses gate', s2.gateVisible === false, `visible=${s2.gateVisible}`);
    // Menu is open at boot; close it so the loop can run in portrait.
    await page.evaluate(() => window.__parkMenu && window.__parkMenu.close());
    await sleep(700);
    const s3 = await state(page);
    record('t4 portrait playable after opt-in', s3.running === true, `running=${s3.running}`);
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'orientation_portrait_optedin.png') });
    await page.close();
  }

  // --- portrait -> landscape resumes ---------------------------------------
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
    await sleep(4200);
    await page.evaluate(() => window.__parkMenu && window.__parkMenu.close());
    await sleep(400);
    const before = await state(page);
    // The rotate overlay pauses the loop even though the menu is closed.
    await page.setViewportSize({ width: 844, height: 390 });
    await sleep(700);
    const after = await state(page);
    record(
      't4 landscape hides gate and resumes',
      before.gateVisible && !after.gateVisible && after.running === true,
      `before=${before.gateVisible}/${before.running} after=${after.gateVisible}/${after.running}`,
    );
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'orientation_landscape_resumed.png') });
    await page.close();
  }

  // --- tablets never gated --------------------------------------------------
  for (const [w, h, label] of [
    [768, 1024, 'ipad-portrait'],
    [1024, 768, 'ipad-landscape'],
  ]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
    await sleep(3800);
    const s = await state(page);
    record(`t4 no gate on ${label}`, s.gateVisible === false, `visible=${s.gateVisible}`);
    await page.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nORIENTATION ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

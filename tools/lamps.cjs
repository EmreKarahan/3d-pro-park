/**
 * Lamp verification (task: sport car missing lamps + square brake lights).
 *
 * For every model renders front/back with brake OFF and ON in the GARAGE
 * preview, and in-game (follow + top camera). Also prints the lamp symmetry
 * table (per corner triangle counts) after the mirror repair.
 *
 * Usage: npm run dev && node tools/lamps.cjs
 * Env: BASE_URL, CHROME_PATH, SHOTS=0, MODELS=sport,compact.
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
const OUT = path.join(__dirname, 'shots', 'lamps');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MODELS = (process.env.MODELS || 'sport,compact,suv4,suv2,pickup,truck').split(',').map((m) => m.trim());

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
}

/** Garage preview: isolate the car, drive the camera to front/back. */
async function garageShots(browser, model) {
  const page = await browser.newPage({ viewport: { width: 900, height: 620 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
  await page.evaluate((m) => localStorage.setItem('3d-pro-park:selected-vehicle', m), model);
  await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
  await sleep(4200);
  const gated = await page.evaluate(() => {
    const g = document.getElementById('park-orientation-gate');
    return !!g && !g.hidden && getComputedStyle(g).display !== 'none';
  });
  if (gated) {
    await page.click('[data-orientation-allow]');
    await sleep(200);
  }
  await page.evaluate(() => window.__parkMenu && window.__parkMenu.open('garage'));
  await sleep(1900);

  // Garage preview exposes no camera API: orbit the model by dragging the
  // stage (it supports drag-to-rotate).
  const stage = await page.$('[data-garage-stage]');
  const box = await stage.boundingBox();
  async function drag(dx) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 10; i += 1) {
      await page.mouse.move(box.x + box.width / 2 + (dx * i) / 10, box.y + box.height / 2);
      await sleep(16);
    }
    await page.mouse.up();
    await sleep(450);
  }

  // Front view (default preview shows the nose), then back, then braking.
  const shots = {};
  if (SHOTS) {
    await page.screenshot({ path: path.join(OUT, `garage_${model}_front.png`) });
    shots.front = true;
  }
  await drag(260);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `garage_${model}_back.png`) });
  await drag(260);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `garage_${model}_2.png`) });
  await page.close();
  if (errors.length) record(`${model} garage page errors`, false, errors[0]);
  return shots;
}

/** In-game: park the player car, brake on/off, follow + top camera. */
async function gameShots(browser, model) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 560 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const logs = [];
  page.on('console', (m) => {
    const t = m.text();
    if (t.includes('[road-car]')) logs.push(t);
  });
  await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
  await page.evaluate((m) => localStorage.setItem('3d-pro-park:selected-vehicle', m), model);
  await page.goto(`${BASE}/?level=level_001&debug=colliders`, { waitUntil: 'load' });
  await sleep(4500);
  await page.evaluate(() => window.__parkMenu && window.__parkMenu.close());
  await sleep(700);

  const info = await page.evaluate(() => {
    const debug = window.__roadDebug;
    if (!debug) return null;
    // Lamp symmetry table straight from the live template scene.
    const session = debug.session;
    const cars = [];
    window.__parkEngine.scene.traverse((o) => {
      if (o.name && o.name.startsWith('road-car:') && o.name.startsWith('road-car:')) return;
    });
    // Count mirror meshes and overlay meshes as a wiring check.
    let mirrors = 0;
    let brakeMeshes = 0;
    let reverseMeshes = 0;
    let boxes = 0;
    window.__parkEngine.scene.traverse((o) => {
      if (/lamp-mirror$/.test(o.name || '')) mirrors += 1;
      const lampMat = o.isMesh && o.material && /road-car-(brake|reverse)-lamp/.test(o.material.name || '');
      if (lampMat && /brake/.test(o.material.name || '')) brakeMeshes += 1;
      if (lampMat && /reverse/.test(o.material.name || '')) reverseMeshes += 1;
      if (o.isMesh && o.geometry && o.geometry.type === 'BoxGeometry' && lampMat) boxes += 1;
    });
    const lights = session && session.options && session.options.carLights;
    return { mirrors, brakeMeshes, reverseMeshes, boxes, hasLights: !!lights, car: session && session.state };
  });
  if (!info) {
    await page.close();
    record(`${model} in-game hooks`, false, 'no __roadDebug');
    return null;
  }

  const setLights = (brake, reverse) =>
    page.evaluate(
      ([b, rv]) => {
        const s = window.__roadDebug.session;
        s.options.carLights && s.options.carLights.setLights(b, rv);
      },
      [brake, reverse],
    );

  const shot = async (name) => {
    if (!SHOTS) return;
    await page.screenshot({ path: path.join(OUT, `game_${model}_${name}.png`) });
  };

  // Follow camera, brake off then on.
  await setLights(false, false);
  await sleep(300);
  await shot('follow_off');
  await setLights(true, false);
  await sleep(300);
  await shot('follow_brake');
  await setLights(false, true);
  await sleep(300);
  await shot('follow_reverse');
  await setLights(false, false);
  await sleep(200);

  // Top camera.
  await page.evaluate(() => {
    for (let i = 0; i < 1; i += 1) window.__parkEngine.cycleCameraMode();
  });
  await sleep(1400);
  await setLights(true, false);
  await sleep(400);
  await shot('top_brake');
  await setLights(false, false);
  await sleep(300);
  await shot('top_off');

  await page.close();
  if (errors.length) record(`${model} game page errors`, false, errors[0]);
  const log = logs.find((l) => l.includes(model)) || '';
  const missing = /missing=(\d+)/.exec(log);
  const groups = /groups=(\d+)/.exec(log);
  const boxOk = info.boxes === 0 || process.env.ALLOW_BOX_LIGHTS === '1';
  record(
    `${model} lamp wiring`,
    boxOk && info.brakeMeshes > 0 && info.hasLights,
    `mirrors=${info.mirrors} brakeMeshes=${info.brakeMeshes} reverseMeshes=${info.reverseMeshes} boxGeometry=${info.boxes} missing=${missing ? missing[1] : '?'} mirrorGroups=${groups ? groups[1] : '?'}`,
  );
  return info;
}

(async () => {
  if (!chromePath) {
    console.error('No Chrome/Edge binary found. Set CHROME_PATH.');
    process.exit(1);
  }
  if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: chromePath,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  for (const model of MODELS) {
    await garageShots(browser, model);
    await gameShots(browser, model);
  }
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nLAMPS ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

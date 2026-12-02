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
  await page.evaluate(() => {
    window.__parkMenu?.close();
    // The welcome flow keeps the fixed-step loop stopped; remove the overlay
    // and start the loop directly so keyboard input reaches the gameplay.
    document.querySelector('.park-welcome')?.remove();
    window.__parkEngine?.start();
  });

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

  // idle: sit still for 15 s on every level (all 50: movers run where present,
  // spawn must never be a false positive).
  const idleLevels = only ?? Array.from({ length: 50 }, (_value, index) => index + 1);
  for (const n of idleLevels) {
    await page.evaluate((levelIdValue) => window.__parkEngine?.loadLevel(levelIdValue), levelId(n));
    await page.waitForTimeout(1500);
    const crashed = await page.evaluate(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15000));
      return document.getElementById('crash-warning')?.style.display === 'block';
    });
    if (crashed) failures.push(`${levelId(n)}: crashed while idle for 15 s`);
  }

  // brake lights: player car only, on with the pedal, off when released.
  // Both lamp clusters were merged into ONE overlay mesh per light type
  // (see RoadCarLamps), and its material is named 'road-car-brake-lamp'.
  const lights = await page.evaluate(async (levelIdValue) => {
    const engine = window.__parkEngine;
    await engine.loadLevel(levelIdValue);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const count = () => {
      let found = 0;
      engine.currentLevel.root.traverse((o) => {
        if (o.isMesh && o.visible && o.material?.name === 'road-car-brake-lamp') found += 1;
      });
      return found;
    };
    const idle = count();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }));
    await new Promise((resolve) => setTimeout(resolve, 500));
    const braking = count();
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 's' }));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const released = count();
    return { idle, braking, released };
  }, levelId(levels[0] ?? 1));
  if (lights.idle !== 0) failures.push(`brake lights: ${lights.idle} lit while idle`);
  if (lights.braking !== 1) failures.push(`brake lights: expected 1 lit cluster while braking, got ${lights.braking}`);
  if (lights.released !== 0) failures.push(`brake lights: ${lights.released} still lit after release`);

  // gear store: gear buttons exist, are >= 44px and switch the shared gear.
  const gears = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('[data-input^="gear-"]')];
    const rects = buttons.map((b) => {
      const r = b.getBoundingClientRect();
      return { gear: b.textContent, w: Math.round(r.width), h: Math.round(r.height) };
    });
    return { count: buttons.length, rects };
  });
  if (gears.count !== 4) failures.push(`gear buttons: expected 4, got ${gears.count}`);
  for (const rect of gears.rects) {
    if (rect.w < 44 || rect.h < 44) failures.push(`gear ${rect.gear} too small: ${rect.w}x${rect.h}`);
  }

  // wheels: 2 front steer pivots + 4 roll pivots that react to input.
  // Steer pivots turn around Y; roll pivots spin around the wheel's own
  // axle (local X) — see createRoadCarWheels in RoadCarFactory.
  const wheels = await page.evaluate(async () => {
    const engine = window.__parkEngine;
    const read = () => {
      const out = { steer: [], roll: [] };
      engine.currentLevel.root.traverse((o) => {
        if (typeof o.name !== 'string') return;
        if (o.name.startsWith('wheel-steer:')) out.steer.push(Number(o.rotation.y.toFixed(2)));
        if (o.name.startsWith('wheel-roll:')) out.roll.push(Number(o.rotation.x.toFixed(2)));
      });
      return out;
    };
    const before = read();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }));
    await new Promise((r) => setTimeout(r, 700));
    const right = read();
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'd' }));
    await new Promise((r) => setTimeout(r, 400));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }));
    await new Promise((r) => setTimeout(r, 800));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' }));
    const afterDrive = read();
    return { before, right, afterDrive };
  });
  if (wheels.before.steer.length !== 2) failures.push(`wheels: ${wheels.before.steer.length} steer pivots (expected 2)`);
  if (wheels.before.roll.length !== 4) failures.push(`wheels: ${wheels.before.roll.length} roll pivots (expected 4)`);
  if (!wheels.right.steer.every((y) => y < -0.05)) failures.push(`wheels: right steer not applied (${JSON.stringify(wheels.right.steer)})`);
  const rolled = wheels.afterDrive.roll.filter((z, i) => Math.abs(z - (wheels.before.roll[i] ?? 0)) > 0.02).length;
  if (rolled !== 4) failures.push(`wheels: ${rolled}/4 wheels rolled while driving`);

  // garage: 3D preview canvas + carousel + paint + select.
  const garage = await page.evaluate(async () => {
    window.__parkMenu?.open('garage');
    await new Promise((r) => setTimeout(r, 2500));
    const canvas = document.querySelector('.garage__stage canvas');
    const name = document.querySelector('.garage__name')?.textContent;
    const navs = document.querySelectorAll('.garage__nav').length;
    const swatches = document.querySelectorAll('.garage__swatch').length;
    const oldCards = document.querySelectorAll('.park-car').length;
    document.querySelector('.garage__nav--next')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 800));
    const afterArrow = document.querySelector('.garage__name')?.textContent;
    document.querySelector('.garage__select')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 600));
    const selected = {
      vehicle: localStorage.getItem('3d-pro-park:selected-vehicle'),
      color: localStorage.getItem('3d-pro-park:vehicle-color'),
      label: document.querySelector('.garage__select')?.textContent,
    };
    window.__parkMenu?.close();
    await new Promise((r) => setTimeout(r, 300));
    return { canvas: Boolean(canvas), name, afterArrow, navs, swatches, oldCards, selected };
  });
  if (!garage.canvas) failures.push('garage: no 3D preview canvas');
  if (garage.navs !== 2 || garage.swatches < 3) failures.push(`garage: carousel controls missing (${garage.navs} navs, ${garage.swatches} swatches)`);
  if (garage.oldCards !== 0) failures.push('garage: old SVG cards still rendered');
  if (garage.afterArrow === garage.name) failures.push('garage: arrow did not change car');
  // The "selected" label is localised (SEÇİLİ / SELECTED / ...): the contract
  // is that the choice PERSISTS, not the copy.
  const selectedLabels = ['SEÇİLİ', 'SELECTED'];
  if (
    !garage.selected.vehicle ||
    !garage.selected.color ||
    !selectedLabels.includes(garage.selected.label ?? '')
  ) {
    failures.push(`garage: selection not persisted (${JSON.stringify(garage.selected)})`);
  }

  // audio: horn sounds while held, stops on release; mute silences it.
  const audio = await page.evaluate(async () => {
    const a = window.__parkAudio;
    if (!a) return { missing: true };
    await a.resume();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h' }));
    await new Promise((r) => setTimeout(r, 350));
    const sounding = a.isHornSounding;
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'h' }));
    await new Promise((r) => setTimeout(r, 350));
    const off = a.isHornSounding;
    a.setSettings({ muted: true });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h' }));
    await new Promise((r) => setTimeout(r, 300));
    const mutedSounding = a.isHornSounding;
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'h' }));
    a.setSettings({ muted: false });
    return { sounding, off, mutedSounding, running: a.isRunning };
  });
  if (audio.missing) failures.push('audio: AudioSystem not exposed');
  else {
    if (audio.sounding !== true) failures.push('audio: horn did not sound while held');
    if (audio.off !== false) failures.push('audio: horn kept sounding after release');
    if (audio.mutedSounding !== false) failures.push('audio: horn sounded while muted');
  }

  console.log(`levels checked: ${levels.length}`);
  console.log(`brake lights: ${JSON.stringify(lights)}`);
  console.log(`gear buttons: ${JSON.stringify(gears.rects)}`);
  console.log(`wheels: ${JSON.stringify({ steer: wheels.right.steer, rolled })}`);
  console.log(`garage: ${JSON.stringify({ canvas: garage.canvas, name: garage.name, afterArrow: garage.afterArrow })}`);
  console.log(`audio: ${JSON.stringify(audio)}`);
  console.log(`failures: ${JSON.stringify(failures)}`);
  console.log(`errors: ${JSON.stringify(errors)}`);
  if (wantShots) console.log(`screenshots: ${shotDir}`);
  await browser.close();
  process.exit(failures.length === 0 && errors.length === 0 ? 0 : 1);
})().catch((error) => {
  console.error('FATAL', error);
  process.exit(1);
});

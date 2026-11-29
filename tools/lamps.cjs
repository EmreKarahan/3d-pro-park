/**
 * In-game lamp verification (task: truck/pickup lamps).
 *
 * Loads levels 26 and 27 (the user's repro), drives the player car and takes
 * screenshots with the lamps OFF / BRAKE / REVERSE in the follow, top-down and
 * isometric cameras. Also asserts that the overlay meshes exist and share the
 * expected materials.
 *
 * Usage: npm run dev && node tools/lamps.cjs
 * Env: BASE_URL, CHROME_PATH, MODELS=sport,truck, SHOTS=0.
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
/** model -> the level the user reported (26 = truck, 27 = pickup). */
const LEVEL_FOR = { truck: 26, pickup: 27 };

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
}

async function runModel(browser, model) {
  const level = LEVEL_FOR[model] ?? 1;
  const levelId = `level_${String(level).padStart(3, '0')}`;
  const page = await browser.newPage({ viewport: { width: 1000, height: 560 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
  await page.evaluate((m) => localStorage.setItem('3d-pro-park:selected-vehicle', m), model);
  await page.goto(`${BASE}/?level=${levelId}&debug=colliders`, { waitUntil: 'load' });
  await sleep(4600);
  await page.evaluate(() => window.__parkMenu && window.__parkMenu.close());
  await sleep(700);

  const wiring = await page.evaluate(() => {
    const scene = window.__parkEngine.scene;
    let brake = 0;
    let reverse = 0;
    let boxes = 0;
    scene.traverse((o) => {
      if (!o.isMesh) return;
      const name = o.material?.name ?? '';
      if (name === 'road-car-brake-lamp') brake += 1;
      if (name === 'road-car-reverse-lamp') reverse += 1;
      if ((o.geometry?.type ?? '') === 'BoxGeometry' && /road-car-(brake|reverse)/.test(name)) boxes += 1;
    });
    return { brake, reverse, boxes, hasLights: !!window.__roadDebug.session?.options?.carLights };
  });
  record(
    `${model} overlay wired (level ${level})`,
    wiring.brake > 0 && wiring.reverse > 0 && wiring.boxes === 0 && wiring.hasLights,
    `brakeMesh=${wiring.brake} reverseMesh=${wiring.reverse} boxGeometry=${wiring.boxes}`,
  );

  const setLights = (brake, reverse) =>
    page.evaluate(
      ([b, r]) => {
        const session = window.__roadDebug.session;
        session?.options?.carLights?.setLights(b, r);
      },
      [brake, reverse],
    );

  /** Screen-space bounds of the player car (for a zoomed crop). */
  const carClip = () =>
    page.evaluate(() => {
      const engine = window.__parkEngine;
      const debug = window.__roadDebug;
      const camera = debug.camera;
      let car = null;
      engine.scene.traverse((o) => {
        if (!car && /^road-car:/.test(o.name || '')) car = o;
      });
      if (!car) return null;
      const THREE = Object.getPrototypeOf(car.position).constructor;
      void THREE;
      const box = new (window.__lampsBox3 || Object)();
      void box;
      // Project the 8 corners of the car's world box.
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const v = car.position.clone();
      const bounds = window.__roadDebug.session.state;
      const S = 0.1;
      const cx = (bounds.x - 600) * S;
      const cz = (bounds.y - 325) * S;
      for (const dx of [-3.9, 3.9]) {
        for (const dy of [0, 2.2]) {
          for (const dz of [-1.9, 1.9]) {
            v.set(cx + dx, dy, cz + dz);
            v.project(camera);
            const sx = ((v.x + 1) / 2) * innerWidth;
            const sy = ((1 - v.y) / 2) * innerHeight;
            minX = Math.min(minX, sx);
            maxX = Math.max(maxX, sx);
            minY = Math.min(minY, sy);
            maxY = Math.max(maxY, sy);
          }
        }
      }
      const pad = 26;
      const x = Math.max(0, minX - pad);
      const y = Math.max(0, minY - pad);
      return {
        x: Math.round(x),
        y: Math.round(y),
        width: Math.round(Math.min(innerWidth - x, maxX - minX + pad * 2)),
        height: Math.round(Math.min(innerHeight - y, maxY - minY + pad * 2)),
      };
    });

  // The car spawns mid-map; park it right in front of the camera, nose away.
  const place = (mode) =>
    page.evaluate((m) => {
      const session = window.__roadDebug.session;
      const state = session.state;
      const level = window.__roadDebug.level;
      // Put the car near the middle of the map, tail toward the camera.
      state.x = level.start.x + 90;
      state.y = level.start.y;
      state.angle = 0;
      state.speed = 0;
      void m;
    }, mode);

  const cameras = ['follow', 'top', 'iso'];
  for (let i = 0; i < cameras.length; i += 1) {
    if (i > 0) {
      await page.evaluate(() => window.__parkEngine.cycleCameraMode());
      await sleep(1300);
    }
    await place(cameras[i]);
    await sleep(500);
    for (const [state, brake, reverse] of [
      ['off', false, false],
      ['brake', true, false],
      ['reverse', false, true],
    ]) {
      await setLights(brake, reverse);
      await sleep(420);
      if (SHOTS) {
        const clip = await carClip();
        await page.screenshot({
          path: path.join(OUT, `game_${model}_L${level}_${cameras[i]}_${state}.png`),
          ...(clip && clip.width > 40 && clip.height > 40 ? { clip } : {}),
        });
      }
    }
    await setLights(false, false);
    await sleep(150);
  }
  await page.close();
  if (errors.length) record(`${model} page errors`, false, errors[0]);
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
    await runModel(browser, model);
  }
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nLAMPS ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

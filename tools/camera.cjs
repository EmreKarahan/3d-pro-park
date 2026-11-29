/**
 * Camera framing audit (task 6): the car (and the target in the top-down
 * modes) must stay inside the viewport on 4:3 tablets, while phone framing
 * (aspect >= 1.78) must not change.
 *
 * Projects the player car's 2D footprint corners and the level target into
 * screen space via the live camera, then checks the NDC bounds (|x|,|y| <= 1).
 *
 * Usage: npm run dev && node tools/camera.cjs
 * Env: BASE_URL, CHROME_PATH, SHOTS=0, MODES=0,3.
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
const OUT = path.join(__dirname, 'shots');
const MODES = (process.env.MODES || '0,1,2,3').split(',').map(Number);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILES = [
  { name: 'ipad-4:3-landscape', w: 1024, h: 768 },
  { name: 'ipad-810x1080-flipped', w: 1080, h: 810 },
  { name: 'ipad-mini-4:3', w: 1024, h: 768 },
  { name: 'iphone-17-landscape', w: 874, h: 402 },
  { name: 'iphone-17pro-max', w: 956, h: 440 },
  { name: 'phone-19.5:9', w: 844, h: 390 },
  { name: 'phone-16:9', w: 640, h: 360 },
];

let failures = 0;
function report(name, ok, detail) {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
}

/** Projects car footprint + target and reports NDC extents. */
const MEASURE = () => {
  const debug = window.__roadDebug;
  if (!debug || !debug.session) return null;
  const cam = debug.camera;
  const session = debug.session;
  const state = session.state;
  const S = 0.1; // SCALE_3D
  const toX = (x) => (x - 600) * S;
  const toZ = (y) => (y - 325) * S;
  const halfL = 3.9;
  const halfW = 1.9;
  const a = state.angle;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const points = [];
  for (const [dl, dw] of [
    [halfL, halfW],
    [halfL, -halfW],
    [-halfL, halfW],
    [-halfL, -halfW],
  ]) {
    const ox = ca * dl + -sa * dw;
    const oz = sa * dl + ca * dw;
    points.push({ label: 'car', x: toX(state.x) + ox, z: toZ(state.y) + oz });
  }
  const level = debug.level;
  if (level && level.target) {
    points.push({ label: 'target', x: toX(level.target.x), z: toZ(level.target.y) });
  }
  const V = cam.position.constructor;
  const out = { points: [], cameraAspect: cam.aspect, fov: cam.fov };
  for (const p of points) {
    const v = new V(p.x, 0.6, p.z);
    v.project(cam);
    out.points.push({ label: p.label, ndcX: +v.x.toFixed(3), ndcY: +v.y.toFixed(3) });
  }
  return out;
};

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

  for (const profile of PROFILES) {
    for (const mode of MODES) {
      const page = await browser.newPage({ viewport: { width: profile.w, height: profile.h } });
      await page.goto(`${BASE}/?level=level_001&touch=0&debug=colliders`, { waitUntil: 'load' });
      await sleep(3600);
      await page.evaluate(() => window.__parkMenu && window.__parkMenu.close());
      await sleep(400);
      // Cycle to the requested mode.
      const current = await page.evaluate(() => window.__roadDebug.cameraMode ?? 0);
      for (let i = current, guard = 0; i !== mode && guard < 8; i = (i + 1) % 4, guard += 1) {
        await page.evaluate(() => window.__parkEngine.cycleCameraMode());
        await sleep(150);
      }
      await sleep(1100); // let the lerp settle
      const m = await page.evaluate(MEASURE);
      if (!m) {
        report(`${profile.name} mode${mode}`, false, 'no debug hooks');
        await page.close();
        continue;
      }
      const carPts = m.points.filter((p) => p.label === 'car');
      const targetPts = m.points.filter((p) => p.label === 'target');
      const maxCar = Math.max(...carPts.map((p) => Math.max(Math.abs(p.ndcX), Math.abs(p.ndcY))));
      const maxTarget = Math.max(...targetPts.map((p) => Math.max(Math.abs(p.ndcX), Math.abs(p.ndcY))));
      const okCar = maxCar <= 0.98;
      // Mode 0 must keep the car AND the bay target framed. Modes 2/3 look at
      // the car only, so the distant bay marker may sit far off-screen (that is
      // existing phone behaviour); a 4:3 tablet must simply not be worse.
      const okTarget = mode === 0 ? maxTarget <= 1.0 : maxTarget <= 2.0;
      report(
        `${profile.name} mode${mode} framing`,
        okCar && okTarget,
        `car=${maxCar.toFixed(3)} target=${maxTarget.toFixed(3)} aspect=${m.cameraAspect.toFixed(3)}`,
      );
      if (SHOTS && mode === 0) {
        await page.screenshot({ path: path.join(OUT, `camera_${profile.name.replace(/[:/]/g, '-')}_m${mode}.png`) });
      }
      await page.close();
    }
  }

  await browser.close();
  console.log(`\nCAMERA ${failures === 0 ? 'PASS' : 'FAIL'} — ${failures} issue(s)`);
  if (failures) process.exitCode = 1;
})();

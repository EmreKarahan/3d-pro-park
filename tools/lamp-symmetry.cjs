/**
 * Lamp overlay verification (task: truck/pickup brake & reverse lamps).
 *
 * For every model, checks the real GLB through the production selection code:
 *  - the brake and reverse overlay areas are each < 6% of the rear face,
 *  - left and right sides have equal area and height,
 *  - every overlay vertex stays inside the body box,
 *  - the lamps are symmetric (no "one huge lamp" body panel).
 *
 * Usage: npm run dev && node tools/lamp-symmetry.cjs
 * Env: BASE_URL, CHROME_PATH.
 */
const path = require('path');
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5911';
const MODELS = (process.env.MODELS || 'sport,compact,suv4,suv2,pickup,truck').split(',').map((m) => m.trim());

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
}

/** Runs inside the viewer page (has THREE + the production modules). */
const AUDIT = async ({ model }) => {
  const THREE = await import('/node_modules/three/build/three.module.js');
  const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
  const L = await import('/src/rendering/RoadCarLamps.ts');
  const urls = {
    sport: '/assets/models/cars/SPORT_CAR_01.glb',
    compact: '/assets/models/cars/FREE_CAR_01.glb',
    suv4: '/assets/models/cars/SUV_4DOOR_01.glb',
    suv2: '/assets/models/props/SUV_CAR_01.glb',
    pickup: '/assets/models/cars/FREE_PICKUP_TARP_01.glb',
    truck: '/assets/models/cars/FREE_TRUCK_01.glb',
  };
  const gltf = await new GLTFLoader().loadAsync(urls[model]);
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const carBox = new THREE.Box3().setFromObject(scene);
  const palette = L.createPaletteSampler(L.findPaletteImage(scene));
  const forward = new THREE.Vector3(0, 0, 1); // raw model convention
  const triangles = L.collectLampTriangles(scene, palette, forward);
  const selection = L.selectOverlayLamps(triangles, carBox, forward);

  const bounds = (list, side) => {
    const box = new THREE.Box3();
    let minY = Infinity;
    let maxY = -Infinity;
    for (const t of list) {
      for (const c of t.corners) {
        if ((c.x >= 0 ? 'left' : 'right') !== side) continue;
        box.expandByPoint(c);
        minY = Math.min(minY, c.y);
        maxY = Math.max(maxY, c.y);
      }
    }
    return { empty: box.isEmpty(), minY, maxY, height: maxY - minY };
  };

  const inside = (list) =>
    list.every((t) =>
      t.corners.every(
        (c) =>
          c.x >= carBox.min.x - 0.06 &&
          c.x <= carBox.max.x + 0.06 &&
          c.y >= carBox.min.y - 0.06 &&
          c.y <= carBox.max.y + 0.06 &&
          c.z >= carBox.min.z - 0.06 &&
          c.z <= carBox.max.z + 0.06,
      ),
    );

  return {
    debug: selection.debug,
    brakeL: bounds(selection.brake, 'left'),
    brakeR: bounds(selection.brake, 'right'),
    reverseL: bounds(selection.reverse, 'left'),
    reverseR: bounds(selection.reverse, 'right'),
    brakeInside: inside(selection.brake),
    reverseInside: inside(selection.reverse),
    brakeCount: selection.brake.length,
    reverseCount: selection.reverse.length,
  };
};

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/__lamps.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__lamps && window.__lamps.ready, null, { timeout: 30000 });

  for (const model of MODELS) {
    const audit = await page.evaluate(AUDIT, { model });
    const d = audit.debug;
    const brakePct = (100 * d.brakeArea) / d.rearFaceArea;
    const reversePct = (100 * d.reverseArea) / d.rearFaceArea;

    record(
      `${model} brake overlay < 6% of rear face`,
      brakePct < 6,
      `${brakePct.toFixed(2)}% (fallback=${d.brakeFallback})`,
    );
    record(
      `${model} reverse overlay < 6% of rear face`,
      reversePct < 6,
      `${reversePct.toFixed(2)}% (fallback=${d.reverseFallback})`,
    );
    record(
      `${model} brake left/right equal size`,
      Math.abs(d.brakeLeftArea - d.brakeRightArea) <= Math.max(1e-6, d.brakeArea * 0.02) &&
        audit.brakeL.height > 0 &&
        Math.abs(audit.brakeL.height - audit.brakeR.height) <= 0.02,
      `L=${d.brakeLeftArea.toFixed(4)} R=${d.brakeRightArea.toFixed(4)} hL=${audit.brakeL.height.toFixed(3)} hR=${audit.brakeR.height.toFixed(3)}`,
    );
    record(
      `${model} reverse left/right equal size`,
      Math.abs(d.reverseLeftArea - d.reverseRightArea) <= Math.max(1e-6, d.reverseArea * 0.02) &&
        audit.reverseL.height > 0 &&
        Math.abs(audit.reverseL.height - audit.reverseR.height) <= 0.02,
      `L=${d.reverseLeftArea.toFixed(4)} R=${d.reverseRightArea.toFixed(4)} hL=${audit.reverseL.height.toFixed(3)} hR=${audit.reverseR.height.toFixed(3)}`,
    );
    record(`${model} brake overlay inside body`, audit.brakeInside, `${audit.brakeCount} tris`);
    record(`${model} reverse overlay inside body`, audit.reverseInside, `${audit.reverseCount} tris`);
  }

  if (errors.length) record('page errors', false, errors[0]);
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nLAMP-SYMMETRY ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

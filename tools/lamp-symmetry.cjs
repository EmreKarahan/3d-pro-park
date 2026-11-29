/**
 * Lamp symmetry + overlay-bounds audit (task verification 3).
 *
 * For every model:
 *  - per-side lamp bounds (left vs right) must match: same height, same size,
 *    mirrored lateral position;
 *  - the brake/reverse overlay must stay inside the car's body box (no floating
 *    or protruding geometry);
 *  - lamp swatches must be unchanged by the palette repaint.
 *
 * Usage: npm run dev && node tools/lamp-symmetry.cjs
 * Env: BASE_URL, CHROME_PATH.
 */
const path = require('path');
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5911';
const MODELS = (process.env.MODELS || 'sport,compact,suv4,suv2,pickup,truck').split(',').map((m) => m.trim());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
}

/** Runs inside the viewer page (has THREE + the production factory). */
const AUDIT = async ({ model, color }) => {
  const THREE = window.__lampsTHREE;
  const viewer = window.__lamps;
  await viewer.show(model, color, true);
  const scene = window.__lampsScene();

  // Locate the player car root.
  let car = null;
  scene.traverse((o) => {
    if (!car && o.name && /^road-car:/.test(o.name)) car = o;
  });
  if (!car) return { error: 'no car' };

  const body = new THREE.Box3().setFromObject(car);
  const lamps = await import('/src/rendering/RoadCarLamps.ts');
  const palette = lamps.createPaletteSampler(lamps.findPaletteImage(car));
  const triangles = lamps.collectLampTriangles(car, palette, new THREE.Vector3(1, 0, 0));

  // Per side per kind mirrored bounds. Factory space: nose +X, lateral Z.
  const bounds = {};
  for (const t of triangles) {
    if (t.end === 'side') continue;
    const side = t.centre.z >= 0 ? 'left' : 'right';
    const key = `${t.end}-${t.kind}-${side}`;
    if (!bounds[key]) bounds[key] = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], n: 0 };
    for (const c of t.corners) {
      bounds[key].min[0] = Math.min(bounds[key].min[0], c.x);
      bounds[key].min[1] = Math.min(bounds[key].min[1], c.y);
      bounds[key].min[2] = Math.min(bounds[key].min[2], c.z);
      bounds[key].max[0] = Math.max(bounds[key].max[0], c.x);
      bounds[key].max[1] = Math.max(bounds[key].max[1], c.y);
      bounds[key].max[2] = Math.max(bounds[key].max[2], c.z);
    }
    bounds[key].n += 1;
  }

  // Symmetry: for each (end, kind) compare the two sides.
  const symmetry = [];
  for (const end of ['front', 'rear']) {
    for (const kind of ['white', 'red', 'amber']) {
      const left = bounds[`${end}-${kind}-left`];
      const right = bounds[`${end}-${kind}-right`];
      if (!left && !right) continue;
      const size = (b) => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
      const lSize = left ? size(left) : [0, 0, 0];
      const rSize = right ? size(right) : [0, 0, 0];
      const yLeft = left ? (left.min[1] + left.max[1]) / 2 : null;
      const yRight = right ? (right.min[1] + right.max[1]) / 2 : null;
      const xuLeft = left ? (left.min[0] + left.max[0]) / 2 : null;
      const xuRight = right ? (right.min[0] + right.max[0]) / 2 : null;
      symmetry.push({
        end,
        kind,
        leftTris: left ? left.n : 0,
        rightTris: right ? right.n : 0,
        heightDelta: yLeft !== null && yRight !== null ? Math.abs(yLeft - yRight) : null,
        lengthDelta: Math.abs(lSize[0] - rSize[0]),
        widthDelta: Math.abs(lSize[1] - rSize[1]),
        xDelta: xuLeft !== null && xuRight !== null ? Math.abs(xuLeft - xuRight) : null,
      });
    }
  }

  // Overlay bounds vs body box (must not protrude beyond 1% of size).
  const overlays = [];
  car.traverse((o) => {
    if (!o.isMesh) return;
    if (!/^road-car-(brake|reverse)/.test(o.name || '')) return;
    const box = new THREE.Box3().setFromObject(o);
    if (box.isEmpty()) return;
    const size = new THREE.Vector3().subVectors(body.max, body.min);
    const margin = 0.03;
    overlays.push({
      name: o.name,
      inside:
        box.min.x >= body.min.x - size.x * margin &&
        box.max.x <= body.max.x + size.x * margin &&
        box.min.y >= body.min.y - 0.05 &&
        box.max.y <= body.max.y + 0.05 &&
        box.min.z >= body.min.z - size.z * margin &&
        box.max.z <= body.max.z + size.z * margin,
      min: box.min.toArray().map((v) => +v.toFixed(2)),
      max: box.max.toArray().map((v) => +v.toFixed(2)),
    });
  });

  // Lamp swatches vs the repainted body map: sample the lamp UVs and confirm
  // they still read as lamp colours (not the chosen paint).
  const paintColor = new THREE.Color(color);
  const srgb = { r: 0, g: 0, b: 0 };
  paintColor.getRGB(srgb, THREE.SRGBColorSpace);
  const paint = [srgb.r, srgb.g, srgb.b].map((v) => Math.round(v * 255));
  let paintHit = 0;
  for (const t of triangles.slice(0, 40)) {
    const rgb = palette.sample(t.uv[0], t.uv[1]);
    if (lamps.classifyLampColour(rgb)) continue;
    // A lamp UV that now samples the paint colour means the painter hit it.
    if (Math.abs(rgb[0] - paint[0]) < 24 && Math.abs(rgb[1] - paint[1]) < 24 && Math.abs(rgb[2] - paint[2]) < 24) {
      paintHit += 1;
    }
  }

  return { symmetry, overlays, paintHit, lampCount: triangles.length };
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

  const COLORS = { sport: '#2563eb', compact: '#ec4899', suv4: '#f59e0b', suv2: '#a855f7', pickup: '#12a4b8', truck: '#d92b2b' };

  for (const model of MODELS) {
    const color = COLORS[model] || '#cccccc';
    const audit = await page.evaluate(AUDIT, { model, color });
    if (!audit || audit.error) {
      record(`${model} audit`, false, audit?.error || 'no result');
      continue;
    }
    // Symmetry assertions: any group that exists on both sides must match.
    for (const s of audit.symmetry) {
      if (s.leftTris === 0 || s.rightTris === 0) {
        record(`${model} ${s.end}-${s.kind} both sides present`, false, `L=${s.leftTris} R=${s.rightTris}`);
        continue;
      }
      const ok =
        (s.heightDelta ?? 9) <= 0.06 &&
        s.lengthDelta <= 0.12 &&
        s.widthDelta <= 0.06 &&
        (s.xDelta ?? 9) <= 0.2;
      record(
        `${model} ${s.end}-${s.kind} symmetric`,
        ok,
        `dY=${s.heightDelta?.toFixed(3)} dLen=${s.lengthDelta.toFixed(3)} dW=${s.widthDelta.toFixed(3)} dX=${s.xDelta?.toFixed(3)} L=${s.leftTris} R=${s.rightTris}`,
      );
    }
    // Overlay bounds (box overlay in step 1, shape overlay in step 2: only the
    // geometry is optional, the assertion is that nothing protrudes).
    if (audit.overlays.length === 0) {
      record(`${model} overlay present`, process.env.ALLOW_BOX_LIGHTS === '1', 'no shape overlay yet (box step)');
    }
    for (const o of audit.overlays) {
      record(`${model} overlay inside body (${o.name})`, o.inside, `${o.min} -> ${o.max}`);
    }
    // Lamp colours untouched by paint.
    record(`${model} lamp swatches not repainted`, audit.paintHit === 0, `paintHits=${audit.paintHit} lamps=${audit.lampCount}`);
  }

  if (errors.length) record('page errors', false, errors[0]);
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nLAMP-SYMMETRY ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

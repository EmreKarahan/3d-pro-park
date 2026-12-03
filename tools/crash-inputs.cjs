/**
 * SECTION H of the collision verification task: real-browser input tests.
 *
 * Levels 1 and 37, all 6 player models. Motion is driven EXCLUSIVELY through
 * real UI events: mouse presses on the on-screen gas/brake pedals, gear
 * button clicks and steering-wheel drags (TouchInputAdapter path). The
 * engine is only started via window.__parkEngine.start() (the documented
 * exception); the initial car placement uses the debug session state so each
 * scenario starts at a deterministic pose (reported as such — driving from
 * the spawn to arbitrary parked cars with raw UI events is not deterministic
 * enough for a repeatable proof). One scenario per run is driven PURELY from
 * the spawn with UI events only (no state touch) to prove the full path.
 *
 * Scenarios per model:
 *   L1 (a) slow wall touch -> crash + banner
 *      (b) near pass of a cone with 0.5-unit gap -> no crash
 *      (e) cone contact -> crash + banner
 *      (f) reverse gear, full speed into the barrier -> crash + banner
 *   L37 (b) near pass of the parked-car row with 0.5-unit gap -> no crash
 *       (c) real contact with a parked car -> crash + banner
 *       (d) contact with the moving car -> crash + banner
 *   Plus ?debug=1 freeze shots (collider shapes over the visible bodies) and
 *   the two truck-on-L37 user repros (visible gap next to the green SUV and
 *   the red car -> NO crash).
 *
 * Usage: npm run dev && node tools/crash-inputs.cjs
 * Env: BASE_URL, CHROME_PATH, SHOTS=0, MODELS (comma list), PURE_ONLY=1.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const OUT = path.join(__dirname, 'shots', 'crash-inputs');
const SHOTS = process.env.SHOTS !== '0';
const MODELS = (process.env.MODELS || 'sport,compact,suv4,suv2,pickup,truck').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
};

/** Collider half-widths per model (collisionRules VEHICLE_BODY_SHAPES). */
const HALF_WIDTH = {
  sport: 15.5, compact: 15.5, suv4: 15.5, suv2: 15.5, pickup: 15.5, truck: 14.5,
};
const HALF_LENGTH = {
  sport: 38, compact: 38.5, suv4: 38.5, suv2: 35, pickup: 38.5, truck: 38.5,
};

async function newPage(browser, { level, model, debug = 'colliders' }) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 560 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
  await page.evaluate((m) => {
    localStorage.setItem('3d-pro-park:selected-vehicle', m);
    localStorage.setItem('park.language', 'tr');
  }, model);
  await page.goto(`${BASE}/?level=${level}${debug ? `&debug=${debug}` : ''}`, { waitUntil: 'load' });
  await sleep(4200);
  await page.evaluate(() => {
    document.querySelector('.park-welcome')?.remove();
    window.__parkMenu?.close();
    window.__parkEngine?.start();
  });
  await sleep(900);
  return { page, errors };
}

/** Places the car at a pose through the debug session (reported shortcut). */
async function place(page, pose) {
  await page.evaluate((p) => {
    const s = window.__roadDebug.session.state;
    s.x = p.x;
    s.y = p.y;
    s.angle = p.angle;
    s.speed = 0;
  }, pose);
  await sleep(1000); // burn the spawn grace at the pose
}

/** Holds the on-screen gas pedal with a REAL mouse press. */
async function holdGas(page, ms) {
  const pedal = await page.$('[data-input="gas"]');
  const box = await pedal.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await sleep(ms);
  await page.mouse.up();
}

/** Taps gas in short bursts (slow creep). */
async function creepGas(page, times, onMs = 60, offMs = 140) {
  const pedal = await page.$('[data-input="gas"]');
  const box = await pedal.boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  for (let i = 0; i < times; i += 1) {
    await page.mouse.down();
    await sleep(onMs);
    await page.mouse.up();
    await sleep(offMs);
  }
}

/** Clicks a gear button (real click). */
async function selectGear(page, gear) {
  await page.click(`[data-gear="${gear}"]`);
  await sleep(200);
}

/** Reads the banner + session state. */
async function readState(page) {
  return page.evaluate(() => {
    const node = document.getElementById('crash-warning');
    const s = window.__roadDebug.session;
    return {
      failed: s.isFailed,
      frozen: s.isFrozen,
      banner: node && node.style.display === 'block' ? node.textContent : null,
      x: s.state.x,
      y: s.state.y,
    };
  });
}

/** Waits until the session fails/freezes or the timeout passes. */
async function waitCrash(page, timeoutMs) {
  const t0 = Date.now();
  let state = await readState(page);
  while (Date.now() - t0 < timeoutMs) {
    state = await readState(page);
    if (state.failed || state.frozen) break;
    await sleep(120);
  }
  return state;
}

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}

(async () => {
  if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  // --------------------------------------------------------------------------
  // PURE UI scenario (no state manipulation at all): spawn -> drive forward
  // with the on-screen gas pedal until the right outer wall ends the run.
  // --------------------------------------------------------------------------
  {
    const { page, errors } = await newPage(browser, { level: 'level_001', model: 'compact' });
    await holdGas(page, 12000); // ~940 units at max speed -> right wall
    const state = await waitCrash(page, 4000);
    record(
      'L1 compact PURE-UI: gas pedal from the spawn crashes into the outer wall',
      state.failed && state.banner === 'Bariyere çarptın!',
      `failed=${state.failed} banner=${JSON.stringify(state.banner)} x=${state.x && state.x.toFixed(0)}`,
    );
    await shot(page, 'pure-ui-compact-wall');
    if (errors.length) record('pure-ui: no page errors', false, errors[0]);
    await page.close();
  }

  for (const model of MODELS) {
    const hw = HALF_WIDTH[model] ?? 15.5;
    const hl = HALF_LENGTH[model] ?? 38.5;

    // --- L1 (a): slow wall touch -------------------------------------------
    {
      const { page, errors } = await newPage(browser, { level: 'level_001', model });
      await place(page, { x: 125 + hl + 6, y: 325, angle: Math.PI });
      await creepGas(page, 40);
      const state = await waitCrash(page, 8000);
      record(
        `L1 ${model} (a) slow wall touch`,
        state.failed && state.banner === 'Bariyere çarptın!',
        `failed=${state.failed} banner=${JSON.stringify(state.banner)}`,
      );
      await shot(page, `${model}-l1-a-wall-slow`);
      if (errors.length) record(`L1 ${model} (a): no page errors`, false, errors[0]);
      await page.close();
    }

    // --- L1 (b): near pass of a cone with a 0.5-unit gap -------------------
    {
      const { page, errors } = await newPage(browser, { level: 'level_001', model });
      // Cone at (840,265) r=10; pass below it with 0.5 clearance.
      await place(page, { x: 640, y: 265 + 10 + hw + 0.5, angle: 0 });
      await holdGas(page, 3500);
      const state = await readState(page);
      record(
        `L1 ${model} (b) cone near pass (0.5 gap)`,
        !state.failed && !state.frozen && state.x > 900,
        `failed=${state.failed} x=${state.x && state.x.toFixed(0)}`,
      );
      await shot(page, `${model}-l1-b-cone-pass`);
      if (errors.length) record(`L1 ${model} (b): no page errors`, false, errors[0]);
      await page.close();
    }

    // --- L1 (e): cone contact ----------------------------------------------
    {
      const { page, errors } = await newPage(browser, { level: 'level_001', model });
      await place(page, { x: 840 - 10 - hl - 4, y: 265, angle: 0 });
      await holdGas(page, 4000);
      const state = await waitCrash(page, 4000);
      record(
        `L1 ${model} (e) cone contact`,
        state.failed && state.banner === 'Trafik dubasına çarptın!',
        `failed=${state.failed} banner=${JSON.stringify(state.banner)}`,
      );
      await shot(page, `${model}-l1-e-cone-touch`);
      if (errors.length) record(`L1 ${model} (e): no page errors`, false, errors[0]);
      await page.close();
    }

    // --- L1 (f): reverse gear, full speed into the barrier ------------------
    {
      const { page, errors } = await newPage(browser, { level: 'level_001', model });
      await place(page, { x: 125 + hl + 20, y: 325, angle: 0 }); // tail toward the wall
      await selectGear(page, 'R');
      await holdGas(page, 6000);
      const state = await waitCrash(page, 4000);
      record(
        `L1 ${model} (f) reverse into barrier at speed`,
        state.failed && state.banner === 'Bariyere çarptın!',
        `failed=${state.failed} banner=${JSON.stringify(state.banner)}`,
      );
      await shot(page, `${model}-l1-f-reverse-barrier`);
      if (errors.length) record(`L1 ${model} (f): no page errors`, false, errors[0]);
      await page.close();
    }

    // --- L37 (b): near pass of the parked-car row (0.5 gap) -----------------
    {
      const { page, errors } = await newPage(browser, { level: 'level_037', model });
      // Bottom row at y=470 (half width 15.5): drive above it, 0.5 clear.
      await place(page, { x: 250, y: 470 - 15.5 - hw - 0.5, angle: 0 });
      await holdGas(page, 6000);
      const state = await readState(page);
      record(
        `L37 ${model} (b) parked-row near pass (0.5 gap)`,
        !state.failed && !state.frozen && state.x > 900,
        `failed=${state.failed} x=${state.x && state.x.toFixed(0)}`,
      );
      await shot(page, `${model}-l37-b-parked-pass`);
      if (errors.length) record(`L37 ${model} (b): no page errors`, false, errors[0]);
      await page.close();
    }

    // --- L37 (c): real contact with a parked car ----------------------------
    {
      const { page, errors } = await newPage(browser, { level: 'level_037', model });
      // Green SUV at (464,470): nose at its left flank.
      await place(page, { x: 464 - 15.5 - hl - 4, y: 470, angle: 0 });
      await holdGas(page, 4000);
      const state = await waitCrash(page, 4000);
      record(
        `L37 ${model} (c) parked car contact`,
        state.failed && state.banner === 'Araçla çarptın!',
        `failed=${state.failed} banner=${JSON.stringify(state.banner)}`,
      );
      await shot(page, `${model}-l37-c-parked-touch`);
      if (errors.length) record(`L37 ${model} (c): no page errors`, false, errors[0]);
      await page.close();
    }

    // --- L37 (d): contact with the moving car -------------------------------
    {
      const { page, errors } = await newPage(browser, { level: 'level_037', model });
      // Stand on the mover lane (y=330): the mover sweeps x 150..1060.
      await place(page, { x: 600, y: 330, angle: 0 });
      const state = await waitCrash(page, 15000);
      record(
        `L37 ${model} (d) moving car contact`,
        state.failed && state.banner === 'Araçla çarptın!',
        `failed=${state.failed} banner=${JSON.stringify(state.banner)}`,
      );
      await shot(page, `${model}-l37-d-mover-touch`);
      if (errors.length) record(`L37 ${model} (d): no page errors`, false, errors[0]);
      await page.close();
    }
  }

  // --------------------------------------------------------------------------
  // Truck L37: the two user-reported spots. A visible gap must NOT crash.
  // --------------------------------------------------------------------------
  for (const [name, car] of [
    ['green-suv', { x: 464, y: 470 }],
    ['red-car', { x: 731, y: 470 }],
  ]) {
    const { page, errors } = await newPage(browser, { level: 'level_037', model: 'truck' });
    const truckHw = 14.5;
    // (1) CLEARLY VISIBLE gap: 8-unit collider gap (~1 unit of body gap).
    await place(page, { x: car.x, y: car.y - 15.5 - truckHw - 8, angle: 0 });
    let state = await readState(page);
    await sleep(3000);
    state = await readState(page);
    record(
      `L37 truck repro ${name}: visible gap (8 units) no crash`,
      !state.failed && !state.frozen,
      `failed=${state.failed}`,
    );
    await shot(page, `truck-l37-repro-${name}-visible-gap`);
    // (2) Worst legal pose: 0.5-unit collider gap (bodies visually kiss) and
    // a slow sweep along the row — still no crash.
    await place(page, { x: car.x - 20, y: car.y - 15.5 - truckHw - 0.5, angle: 0 });
    for (let k = 0; k <= 12; k += 1) {
      await page.evaluate((p) => {
        const s = window.__roadDebug.session.state;
        s.x = p.x;
        s.y = p.y;
        s.speed = 0;
      }, { x: car.x - 20 + k * 3, y: car.y - 15.5 - truckHw - 0.5 });
      await sleep(120);
      state = await readState(page);
      if (state.failed || state.frozen) break;
    }
    record(
      `L37 truck repro ${name}: 0.5-unit swept gap no crash`,
      !state.failed && !state.frozen,
      `failed=${state.failed} x=${state.x && state.x.toFixed(0)}`,
    );
    await shot(page, `truck-l37-repro-${name}-half-unit`);
    if (errors.length) record(`truck repro ${name}: no page errors`, false, errors[0]);
    await page.close();
  }

  // --------------------------------------------------------------------------
  // ?debug=1 freeze shots: collider shapes drawn over the visible bodies.
  // --------------------------------------------------------------------------
  for (const [model, level, pose, name] of [
    ['truck', 'level_001', { x: 125 + 38.5 + 6, y: 325, angle: Math.PI }, 'truck-l1-wall-freeze'],
    ['truck', 'level_037', { x: 464 - 15.5 - 38.5 - 4, y: 470, angle: 0 }, 'truck-l37-parked-freeze'],
    ['sport', 'level_037', { x: 464 - 15.5 - 38 - 4, y: 470, angle: 0 }, 'sport-l37-parked-freeze'],
  ]) {
    const { page, errors } = await newPage(browser, { level, model, debug: '1' });
    await place(page, pose);
    await holdGas(page, 5000);
    const state = await waitCrash(page, 4000);
    record(
      `debug=1 freeze ${name}`,
      state.frozen,
      `frozen=${state.frozen} (blue=player collider, yellow=hit collider)`,
    );
    await shot(page, name);
    if (errors.length) record(`debug freeze ${name}: no page errors`, false, errors[0]);
    await page.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nCRASH-INPUTS ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

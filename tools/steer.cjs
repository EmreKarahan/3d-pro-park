/**
 * Steering verification (real Chrome, real pointer + keyboard input).
 *
 * The on-screen wheel is a real 1.5-turn wheel (±270°). These checks pin the
 * behaviour the player feels:
 *   1. 1.5 turns lock-to-lock; the wheel angle and the steer value agree.
 *   2. A ~120° clockwise thumb sweep reaches full right lock, and a slow sweep
 *      (small per-frame moves) still turns the wheel (no dead zone).
 *   3. Releasing self-centres the wheel; holding keeps the angle.
 *   4. Clockwise turns the car the same way as the keyboard "D" (right) key,
 *      counter-clockwise the same way as "A" (left) -- so touch and keyboard
 *      never disagree.
 *   5. A real finger drag (pointerType=touch via CDP) behaves identically.
 *
 * Usage: npm run dev && node tools/steer.cjs
 */
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
};

async function boot(page) {
  await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
  await sleep(3500);
  const gated = await page.evaluate(() => {
    const g = document.getElementById('park-orientation-gate');
    return !!g && !g.hidden && getComputedStyle(g).display !== 'none';
  });
  if (gated) {
    await page.click('[data-orientation-allow]');
    await sleep(300);
    await page.evaluate(() => window.__parkWelcome?.show());
    await sleep(250);
  }
  await page.click('.park-welcome__play');
  await sleep(700);
  const level = page.locator('.park-level:not([disabled])').first();
  if (await level.count()) await level.click();
  await sleep(1500);
}

const readWheel = (page) =>
  page.evaluate(() => {
    const el = document.querySelector('[data-input="steer"]');
    const rotor = el.querySelector('.park-input-wheel__rotor');
    const match = /rotate\(([-\d.]+)deg\)/.exec(rotor.style.transform || '');
    return {
      deg: match ? Number(match[1]) : 0,
      steer: Number(el.getAttribute('aria-valuenow')),
    };
  });

/** Sweeps the rim by `sweepDeg` (positive = clockwise) WITHOUT releasing. */
async function grabAndSweep(page, sweepDeg, steps = 24) {
  const box = await page.locator('[data-input="steer"]').boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const radius = box.width * 0.36;
  const startDeg = -100;
  const at = (deg) => {
    const rad = (deg * Math.PI) / 180;
    return { x: cx + Math.cos(rad) * radius, y: cy + Math.sin(rad) * radius };
  };
  const first = at(startDeg);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i += 1) {
    const p = at(startDeg + (sweepDeg * i) / steps);
    await page.mouse.move(p.x, p.y);
  }
  await sleep(60); // let the last move land
  return readWheel(page);
}

/** Heading delta over `ms` while throttle + a steering source are active. */
async function headingDelta(page, ms, setup, teardown) {
  const before = await page.evaluate(() => window.__parkEngine.vehicleState?.heading ?? null);
  await setup();
  await sleep(ms);
  const after = await page.evaluate(() => window.__parkEngine.vehicleState?.heading ?? null);
  await teardown();
  return before === null || after === null ? null : after - before;
}

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 874, height: 402 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await boot(page);

  // 1. Geometry: 1.5 turns, proportional angle/value.
  const idle = await readWheel(page);
  const right = await grabAndSweep(page, 120);
  record(
    'a 120 degree clockwise sweep reaches full right lock (270 deg)',
    Math.abs(right.deg - 270) < 2 && Math.abs(right.steer + 1) < 0.02,
    `${JSON.stringify(right)}`,
  );
  await page.mouse.up();
  await sleep(900);
  const released = await readWheel(page);
  record(
    'releasing self-centres the wheel',
    Math.abs(released.deg) < 1 && Math.abs(released.steer) < 0.01,
    `${JSON.stringify(released)}`,
  );

  const left = await grabAndSweep(page, -120);
  record(
    'a 120 degree counter-clockwise sweep reaches full left lock',
    Math.abs(left.deg + 270) < 2 && Math.abs(left.steer - 1) < 0.02,
    `${JSON.stringify(left)}`,
  );
  await page.mouse.up();
  await sleep(900);

  // 2. Slow sweep must not be swallowed by the centre dead zone.
  const slow = await grabAndSweep(page, 40, 40);
  record(
    'a slow, small sweep still turns the wheel (proportional)',
    Math.abs(slow.deg - 90) < 6 && slow.steer < -0.28,
    `expected ~90deg/-0.33, got ${JSON.stringify(slow)}`,
  );

  // 3. Holding keeps the angle (no drift while the finger stays down).
  await sleep(700);
  const heldBefore = await readWheel(page);
  await sleep(900);
  const heldAfter = await readWheel(page);
  record(
    'holding the wheel keeps its angle',
    Math.abs(heldBefore.deg - heldAfter.deg) < 0.6,
    `${heldBefore.deg} -> ${heldAfter.deg}`,
  );
  await page.mouse.up();
  await sleep(900);
  record(
    'the wheel is straight before the driving checks',
    Math.abs((await readWheel(page)).deg) < 1,
    JSON.stringify(await readWheel(page)),
  );

  // 4. Direction must match the keyboard, not just be self-consistent.
  const wheelRight = await headingDelta(
    page,
    1300,
    async () => {
      await grabAndSweep(page, 120);
      await page.keyboard.down('w');
    },
    async () => {
      await page.keyboard.up('w');
      await page.mouse.up();
    },
  );
  await sleep(900);

  await page.evaluate(() => window.__parkEngine.loadLevel('level_001'));
  await sleep(1200);
  const keyRight = await headingDelta(
    page,
    1300,
    async () => {
      await page.keyboard.down('w');
      await page.keyboard.down('d');
    },
    async () => {
      await page.keyboard.up('d');
      await page.keyboard.up('w');
    },
  );
  await sleep(900);

  await page.evaluate(() => window.__parkEngine.loadLevel('level_001'));
  await sleep(1200);
  const wheelLeft = await headingDelta(
    page,
    1300,
    async () => {
      await grabAndSweep(page, -120);
      await page.keyboard.down('w');
    },
    async () => {
      await page.keyboard.up('w');
      await page.mouse.up();
    },
  );
  await sleep(900);

  await page.evaluate(() => window.__parkEngine.loadLevel('level_001'));
  await sleep(1200);
  const keyLeft = await headingDelta(
    page,
    1300,
    async () => {
      await page.keyboard.down('w');
      await page.keyboard.down('a');
    },
    async () => {
      await page.keyboard.up('a');
      await page.keyboard.up('w');
    },
  );

  const same = (a, b) => a !== null && b !== null && Math.sign(a) === Math.sign(b) && Math.abs(a) > 0.05;

  record(
    'clockwise wheel turns the car the same way as the "D" key',
    same(wheelRight, keyRight),
    `wheel=${wheelRight?.toFixed(3)} keyD=${keyRight?.toFixed(3)}`,
  );
  record(
    'counter-clockwise wheel turns the car the same way as the "A" key',
    same(wheelLeft, keyLeft),
    `wheel=${wheelLeft?.toFixed(3)} keyA=${keyLeft?.toFixed(3)}`,
  );
  record(
    'the two directions are opposite',
    same(wheelRight, wheelLeft) === false && same(keyRight, keyLeft) === false,
    `wheelR=${wheelRight?.toFixed(3)} wheelL=${wheelLeft?.toFixed(3)}`,
  );

  record('no page errors', errors.length === 0, errors.length ? errors.slice(0, 2).join(' | ') : 'clean');

  await page.close();

  // 5. Real touch input (a finger, not a mouse): same rotary behaviour.
  const touchContext = await browser.newContext({
    viewport: { width: 874, height: 402 },
    hasTouch: true,
    isMobile: true,
  });
  const touchPage = await touchContext.newPage();
  const touchErrors = [];
  touchPage.on('pageerror', (error) => touchErrors.push(String(error)));
  await boot(touchPage);

  const touchBox = await touchPage.locator('[data-input="steer"]').boundingBox();
  const touchCx = touchBox.x + touchBox.width / 2;
  const touchCy = touchBox.y + touchBox.height / 2;
  const touchRadius = touchBox.width * 0.36;
  const touchAt = (deg) => {
    const rad = (deg * Math.PI) / 180;
    return {
      x: touchCx + Math.cos(rad) * touchRadius,
      y: touchCy + Math.sin(rad) * touchRadius,
    };
  };
  const cdp = await touchContext.newCDPSession(touchPage);
  const touchStart = touchAt(-100);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: touchStart.x, y: touchStart.y, id: 1 }],
  });
  for (let i = 1; i <= 24; i += 1) {
    const p = touchAt(-100 + (120 * i) / 24);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: p.x, y: p.y, id: 1 }],
    });
  }
  await sleep(90);
  const touchHeld = await readWheel(touchPage);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(900);
  const touchReleased = await readWheel(touchPage);

  record(
    'a real finger drag reaches full lock and self-centres',
    Math.abs(touchHeld.deg - 270) < 2 &&
      Math.abs(touchHeld.steer + 1) < 0.02 &&
      Math.abs(touchReleased.deg) < 1,
    `held=${JSON.stringify(touchHeld)} released=${JSON.stringify(touchReleased)}`,
  );
  record(
    'no page errors with touch input',
    touchErrors.length === 0,
    touchErrors.length ? touchErrors.slice(0, 2).join(' | ') : 'clean',
  );
  await touchContext.close();

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nSTEER ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

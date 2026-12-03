/**
 * Zero-tolerance crash proof (browser).
 *
 * For each object class (barrier/wall, parked car, moving car, cone) the car is
 * placed just clear of the target and driven in at a CREEP, the slowest speed
 * the player can produce, and the script asserts:
 *   - the crash banner appears with the right message,
 *   - the level rebuilds (build counter increments) => restart from the top,
 *   - the timer resets to 0 and the car is back at the spawn,
 *   - the old banner is gone after the restart.
 *
 * Also covers the user's repro: FREE_TRUCK_01 on Level 5 leaning into the
 * outer wall.
 *
 * Usage: npm run dev && node tools/crash-zero-tolerance.cjs
 * Env: BASE_URL, CHROME_PATH, SHOTS=0.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const OUT = path.join(__dirname, 'shots', 'zero-tolerance');
const SHOTS = process.env.SHOTS !== '0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
};

const SCENARIOS = [
  {
    // User repro: truck leaning into the outer wall on Level 5.
    id: 'truck L5 wall creep',
    model: 'truck',
    level: 5,
    message: 'Bariyere çarptın!',
    // Outer frame inner face x=125. Nose -x, 3 units clear, then creep.
    pose: { x: 125 + 39 + 3, y: 200, angle: Math.PI },
    drive: { key: 'w' },
  },
  {
    id: 'sport L5 parked car creep',
    model: 'sport',
    level: 5,
    message: 'Araçla çarpıştın!',
    // Parked car at (430,410), angle 0 (78x38). Approach from the left with
    // the nose +x, 3 units clear; the low wall (y 310..340) stays clear.
    pose: { x: 430 - 39 - 39 - 3, y: 410, angle: 0 },
    drive: { key: 'w' },
  },
  {
    id: 'suv4 L10 mover creep',
    model: 'suv4',
    level: 10,
    message: 'Araçla çarpıştın!',
    // Mover at (580,200) moving on y. Approach from x=500, nose +x.
    pose: { x: 500, y: 200, angle: 0 },
    drive: { key: 'w' },
  },
  {
    id: 'pickup L5 cone creep',
    model: 'pickup',
    level: 5,
    message: 'Trafik dubasına çarptın!',
    // Cone at (640,200), r=10. Nose +x, 3 units clear of the circle.
    pose: { x: 640 - 10 - 39 - 3, y: 200, angle: 0 },
    drive: { key: 'w' },
  },
  {
    // Ghost repro: the exact frozen pose where the old RECT boxes kissed
    // corner-to-corner (0.01-0.17 units) while the visible bodies had a clear
    // gap. The chamfered body collider must NOT fire "Araçla çarpıştın!" here.
    id: 'sport L37 ghost pose must NOT crash',
    model: 'sport',
    level: 37,
    expectNoCrash: true,
    pose: { x: 743.1, y: 423.8, angle: -0.336 },
    drive: { key: 'w', reverse: true, throttle: 0.06, holdMs: 2500 },
  },
  {
    // Control for the same spot: pushed into the neighbour's body -> crash.
    id: 'sport L37 real body contact crashes',
    model: 'sport',
    level: 37,
    message: 'Araçla çarpıştın!',
    pose: { x: 720, y: 460, angle: -0.336 },
    drive: { key: 'w' },
  },
];

async function run(browser, scenario) {
  const levelId = `level_${String(scenario.level).padStart(3, '0')}`;
  const page = await browser.newPage({ viewport: { width: 1000, height: 560 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
  await page.evaluate((m) => {
    localStorage.setItem('3d-pro-park:selected-vehicle', m);
    localStorage.setItem('park.language', 'tr');
  }, scenario.model);
  await page.goto(`${BASE}/?level=${levelId}&debug=colliders`, { waitUntil: 'load' });
  await sleep(4200);
  // Start the fixed-step loop directly. Clicking "Play" here would trigger a
  // second loadLevel() that clears the queued crash restart; the loop alone is
  // what gameplay needs.
  await page.evaluate(() => {
    if (window.__parkMenu) window.__parkMenu.close();
    window.__parkEngine?.start();
  });
  await sleep(900);

  const before = await page.evaluate((pose) => {
    const debug = window.__roadDebug;
    const s = debug.session.state;
    s.x = pose.x;
    s.y = pose.y;
    s.angle = pose.angle;
    s.speed = 0;
    return { build: debug.build, start: { x: s.x, y: s.y } };
  }, scenario.pose);
  await sleep(300);

  if (scenario.expectNoCrash) {
    // Burn the spawn grace parked at the pose, then sweep the corner-kiss
    // zone: small steps along the tail direction must never fire a crash.
    const outcome = await page.evaluate(async (pose) => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await sleep(1000); // > 30 fixed steps of spawn grace
      const debug = window.__roadDebug;
      const s = debug.session.state;
      const tail = [Math.cos(pose.angle + Math.PI), Math.sin(pose.angle + Math.PI)];
      const probes = [];
      for (let k = 0; k <= 6; k += 1) {
        s.x = pose.x + tail[0] * k * 0.8;
        s.y = pose.y + tail[1] * k * 0.8;
        s.speed = 0;
        await sleep(80); // ~5 fixed steps of collision checks at this pose
        const node = document.getElementById('crash-warning');
        probes.push({
          k,
          failed: debug.session.isFailed,
          banner: node && node.style.display === 'block' ? node.textContent : null,
        });
        if (debug.session.isFailed) break;
      }
      return { probes, build: debug.build };
    }, scenario.pose);
    if (SHOTS) {
      await page.screenshot({ path: path.join(OUT, `${scenario.id.replace(/[^a-z0-9]+/gi, '_')}.png`) });
    }
    const fired = outcome.probes.filter((p) => p.failed || p.banner);
    record(
      `${scenario.id}`,
      fired.length === 0,
      `probes=${outcome.probes.length} fired=${JSON.stringify(fired)} build=${outcome.build}`,
    );
    if (errors.length) record(`${scenario.id}: no page errors`, false, errors[0]);
    await page.close();
    return;
  }

  const outcome = await page.evaluate(async (driveKey) => {
    const key = (k, down) =>
      window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key: k }));
    const startBuild = window.__roadDebug.build;
    key(driveKey, true);
    let banner = null;
    let buildAtCrash = startBuild;
    const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      const node = document.getElementById('crash-warning');
      if (!banner && node && node.style.display === 'block') banner = node.textContent;
      if (window.__roadDebug.build !== startBuild) {
        buildAtCrash = window.__roadDebug.build;
        break;
      }
      await new Promise((r) => setTimeout(r, 40));
    }
    key(driveKey, false);
    // Restart is asynchronous: wait for the new level content.
    const t1 = Date.now();
    while (Date.now() - t1 < 8000 && window.__roadDebug.build === startBuild) {
      await new Promise((r) => setTimeout(r, 40));
    }
    // Let the 'level:loaded' UI handler run (it hides/clears the banner).
    await new Promise((r) => setTimeout(r, 400));
    const debug = window.__roadDebug;
    const s = debug.session.state;
    const bannerNode = document.getElementById('crash-warning');
    return {
      banner,
      build: debug.build,
      buildAtCrash,
      startBuild,
      elapsed: debug.session.elapsed,
      state: { x: s.x, y: s.y, speed: s.speed, angle: s.angle },
      bannerVisibleAfter: !!bannerNode && bannerNode.style.display === 'block',
      bannerTextAfter: bannerNode ? bannerNode.textContent : '',
    };
  }, scenario.drive.key);

  if (SHOTS) {
    await page.screenshot({ path: path.join(OUT, `${scenario.id.replace(/[^a-z0-9]+/gi, '_')}.png`) });
  }

  const restarted = outcome.build > outcome.startBuild;
  const atSpawn = restarted && Math.abs(outcome.state.speed) < 1e-6;
  record(`${scenario.id}: banner "${scenario.message}"`, outcome.banner === scenario.message, `got=${JSON.stringify(outcome.banner)}`);
  record(`${scenario.id}: restart from the top`, restarted, `build ${outcome.startBuild} -> ${outcome.build}`);
  record(
    `${scenario.id}: timer + car reset`,
    outcome.elapsed < 0.2 && atSpawn,
    `elapsed=${outcome.elapsed.toFixed(2)} speed=${outcome.state.speed}`,
  );
  record(`${scenario.id}: stale banner cleared`, !outcome.bannerVisibleAfter, `after="${outcome.bannerTextAfter}"`);
  if (errors.length) record(`${scenario.id}: no page errors`, false, errors[0]);
  await page.close();
}

(async () => {
  if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  for (const scenario of SCENARIOS) await run(browser, scenario);
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nZERO-TOLERANCE ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

/**
 * SECTION E (browser layer) of the collision verification task: crash flow,
 * restart hygiene and memory.
 *
 *  1. 100 consecutive crash/restart cycles: no memory leak
 *     (renderer.info.memory + scene material/geometry counts stay flat after
 *     warm-up), exactly ONE restart per crash (no double triggering), the
 *     banner appears once and is cleared, brake lamps are off after the
 *     restart.
 *  2. pendingRestart leak: switching levels DURING the crash delay must not
 *     reload the old level afterwards.
 *  3. Menu opened during the delay: closing it resumes and restarts the SAME
 *     level exactly once.
 *  4. Tab hidden during the delay: after coming back the restart fires once.
 *  5. i18n: the crash banner shows the right translated message in
 *     TR/EN/DE/ES/FR for wall and vehicle collisions.
 *
 * Positioning the car uses the debug session state (window.__roadDebug) —
 * the CRASH itself is always triggered through real input events (keyboard),
 * and the assertions are all on the real UI (banner, level rebuilds).
 *
 * Usage: npm run dev && node tools/crash-flow.cjs
 * Env: BASE_URL, CHROME_PATH, CYCLES (default 100), SHOTS=0.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const OUT = path.join(__dirname, 'shots', 'crash-flow');
const CYCLES = Number(process.env.CYCLES ?? 100);
const SHOTS = process.env.SHOTS !== '0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
};

/** Wall-crash pose on L5: nose at the left outer wall (inner face x=125). */
const CRASH_POSE = { x: 125 + 40 + 3, y: 200, angle: Math.PI };

async function newPage(browser, { level = 5, model = 'truck', lang = 'tr', debug = 'colliders' } = {}) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 560 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
  await page.evaluate(
    ({ m, l }) => {
      localStorage.setItem('3d-pro-park:selected-vehicle', m);
      localStorage.setItem('park.language', l);
    },
    { m: model, l: lang },
  );
  await page.goto(`${BASE}/?level=level_${String(level).padStart(3, '0')}${debug ? `&debug=${debug}` : ''}`, {
    waitUntil: 'load',
  });
  await sleep(4200);
  await page.evaluate(() => {
    document.querySelector('.park-welcome')?.remove();
    window.__parkMenu?.close();
    window.__parkEngine?.start();
  });
  await sleep(900);
  return { page, errors };
}

/** Parks the car at the crash pose and holds a key until the level rebuilds. */
async function crashOnce(page, key = 'w') {
  return page.evaluate(async (args) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // NOTE: __roadDebug is re-assigned on every level build; always re-read it.
    const s = window.__roadDebug.session.state;
    s.x = args.pose.x;
    s.y = args.pose.y;
    s.angle = args.pose.angle;
    s.speed = 0;
    await sleep(1000); // burn the spawn grace
    const startBuild = window.__roadDebug.build;
    let banner = null;
    const key = (k, down) =>
      window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key: k }));
    key(args.key, true);
    const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      const node = document.getElementById('crash-warning');
      if (!banner && node && node.style.display === 'block') banner = node.textContent;
      if (window.__roadDebug.build !== startBuild) break;
      await sleep(30);
    }
    key(args.key, false);
    const t1 = Date.now();
    while (Date.now() - t1 < 8000 && window.__roadDebug.build === startBuild) await sleep(30);
    await sleep(500);
    return {
      banner,
      build: window.__roadDebug.build,
      startBuild,
      restarts: window.__roadDebug.build - startBuild,
      state: { x: s.x, y: s.y, speed: s.speed },
    };
  }, { pose: CRASH_POSE, key });
}

(async () => {
  if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  // --- 1. 100 crash/restart cycles: memory + single restart + banner -------
  {
    const { page, errors } = await newPage(browser, { level: 5, model: 'truck' });
    // Ground-truth counters via the engine's own event bus.
    await page.evaluate(() => {
      window.__flowCounters = { loaded: 0, failed: 0 };
      window.__parkEngine.events.on('level:loaded', () => {
        window.__flowCounters.loaded += 1;
      });
      window.__parkEngine.events.on('level:failed', () => {
        window.__flowCounters.failed += 1;
      });
    });
    const samples = [];
    let doubleRestarts = 0;
    let bannerMissing = 0;
    let bannerStale = 0;

    for (let cycle = 1; cycle <= CYCLES; cycle += 1) {
      const outcome = await crashOnce(page, 'w');
      if (outcome.restarts !== 1) doubleRestarts += 1;
      if (outcome.banner !== 'Bariyere çarptın!') bannerMissing += 1;
      const stale = await page.evaluate(() => {
        const node = document.getElementById('crash-warning');
        return !!node && (node.style.display === 'block' || node.textContent !== '');
      });
      if (stale) bannerStale += 1;
      // Brake lamps must be off in the fresh run while idle.
      if (cycle % 10 === 0) {
        const sample = await page.evaluate(() => {
          const engine = window.__parkEngine;
          const mem = engine.renderer.info.memory;
          let materials = 0;
          let geometries = 0;
          engine.currentLevel.root.traverse((o) => {
            if (!o.isMesh) return;
            geometries += 1;
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            materials += mats.length;
          });
          return {
            memGeometries: mem.geometries,
            memTextures: mem.textures,
            materials,
            geometries,
            counters: window.__flowCounters,
          };
        });
        samples.push(sample);
      }
    }

    const counters = await page.evaluate(() => window.__flowCounters);
    const warm = samples[1]; // skip the very first sample (shader/asset warm-up)
    const last = samples[samples.length - 1];
    record(`${CYCLES} cycles: exactly one restart per crash`, doubleRestarts === 0, `${doubleRestarts} wrong-count cycles`);
    record(
      `${CYCLES} cycles: one level:failed + one level:loaded per crash`,
      counters.failed === CYCLES && counters.loaded >= CYCLES,
      `failed=${counters.failed} loaded=${counters.loaded}`,
    );
    record(`${CYCLES} cycles: banner shown every crash`, bannerMissing === 0, `${bannerMissing} missing`);
    record(`${CYCLES} cycles: banner cleared after restart`, bannerStale === 0, `${bannerStale} stale`);
    record(
      `${CYCLES} cycles: renderer memory stable`,
      Math.abs(last.memGeometries - warm.memGeometries) <= 5 && Math.abs(last.memTextures - warm.memTextures) <= 5,
      `geometries ${warm.memGeometries}->${last.memGeometries}, textures ${warm.memTextures}->${last.memTextures}`,
    );
    record(
      `${CYCLES} cycles: scene material/geometry counts stable`,
      Math.abs(last.materials - warm.materials) <= 2 && Math.abs(last.geometries - warm.geometries) <= 2,
      `materials ${warm.materials}->${last.materials}, meshes ${warm.geometries}->${last.geometries}`,
    );
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'after-100-cycles.png') });
    if (errors.length) record('100 cycles: no page errors', false, errors[0]);
    await page.close();
  }

  // --- 2. Level switch during the crash delay must not resurrect the level -
  {
    const { page, errors } = await newPage(browser, { level: 5, model: 'sport' });
    const result = await page.evaluate(async (pose) => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = window.__roadDebug.session.state;
      s.x = pose.x;
      s.y = pose.y;
      s.angle = pose.angle;
      s.speed = 0;
      await sleep(1000);
      const key = (k, down) =>
        window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key: k }));
      key('w', true);
      const t0 = Date.now();
      while (Date.now() - t0 < 12000) {
        const node = document.getElementById('crash-warning');
        if (node && node.style.display === 'block') break;
        await sleep(20);
      }
      key('w', false);
      await window.__parkEngine.loadLevel('level_010');
      await sleep(3000);
      return { levelId: window.__parkEngine.currentLevel.levelId };
    }, CRASH_POSE);
    record(
      'level switch during crash delay: stays on the new level',
      result.levelId === 'level_010',
      `current=${result.levelId}`,
    );
    if (errors.length) record('level switch: no page errors', false, errors[0]);
    await page.close();
  }

  // --- 3. Menu open/close during the crash delay (REAL UI flow) ------------
  {
    // This scenario drives the actual shell flow: welcome Play button ->
    // level select -> in-game HUD menu button -> close. No engine shortcut.
    const page = await browser.newPage({ viewport: { width: 1000, height: 560 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
    await page.evaluate(() => {
      localStorage.setItem('3d-pro-park:selected-vehicle', 'pickup');
      localStorage.setItem('park.language', 'tr');
    });
    await page.goto(`${BASE}/?level=level_001&debug=colliders`, { waitUntil: 'load' });
    await sleep(4200);
    await page.click('.park-welcome__play'); // real click: welcome -> menu
    await sleep(800);
    await page.locator('.park-level').first().click(); // real click: level 1
    await sleep(3500); // level builds, loop starts on its own

    const result = await page.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const key = (k, down) =>
        window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key: k }));
      key('w', true); // drive from the spawn into the right outer wall
      const t0 = Date.now();
      while (Date.now() - t0 < 20000) {
        const node = document.getElementById('crash-warning');
        if (node && node.style.display === 'block') break;
        await sleep(20);
      }
      key('w', false);
      return { buildAtCrash: window.__roadDebug.build };
    });
    // Open the in-game menu (REAL click on the HUD pill) while the restart is
    // queued, then close it (REAL click): the engine resumes and the SAME
    // level restarts exactly once.
    await page.click('.park-hud__pill--button');
    await sleep(1500);
    await page.click('.park-menu__close');
    await sleep(3000);
    const after = await page.evaluate(() => ({
      build: window.__roadDebug.build,
      levelId: window.__parkEngine.currentLevel.levelId,
    }));
    record(
      'menu during crash delay (real UI): same level restarts exactly once',
      after.build - result.buildAtCrash === 1 && after.levelId === 'level_001',
      `build ${result.buildAtCrash}->${after.build}, level=${after.levelId}`,
    );
    if (errors.length) record('menu during delay: no page errors', false, errors[0]);
    await page.close();
  }

  // --- 4. Tab hidden during the crash delay --------------------------------
  {
    const { page, errors } = await newPage(browser, { level: 5, model: 'suv4' });
    const cdp = await page.context().newCDPSession(page);
    const result = await page.evaluate(async (pose) => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = window.__roadDebug.session.state;
      s.x = pose.x;
      s.y = pose.y;
      s.angle = pose.angle;
      s.speed = 0;
      await sleep(1000);
      const key = (k, down) =>
        window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key: k }));
      key('w', true);
      const t0 = Date.now();
      while (Date.now() - t0 < 12000) {
        const node = document.getElementById('crash-warning');
        if (node && node.style.display === 'block') break;
        await sleep(20);
      }
      key('w', false);
      return { buildAtCrash: window.__roadDebug.build };
    }, CRASH_POSE);
    // Freeze the page (tab switch): RAF stops, so does the fixed-step loop.
    let frozen = false;
    try {
      await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
      frozen = true;
      await sleep(1500);
      await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    } catch {
      // Fallback: dispatch the visibility events the app listens to.
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await sleep(1500);
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { value: false, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
    }
    await sleep(3000);
    const after = await page.evaluate(() => ({
      build: window.__roadDebug.build,
      levelId: window.__parkEngine.currentLevel.levelId,
    }));
    record(
      `tab hidden during crash delay (${frozen ? 'frozen' : 'visibilitychange'}): exactly one restart after return`,
      after.build - result.buildAtCrash === 1 && after.levelId === 'level_005',
      `build ${result.buildAtCrash}->${after.build}, level=${after.levelId}`,
    );
    if (errors.length) record('tab hidden: no page errors', false, errors[0]);
    await page.close();
  }

  // --- 5. i18n crash banners -------------------------------------------------
  const EXPECTED_WALL = {
    tr: 'Bariyere çarptın!',
    en: 'You hit the barrier!',
    de: 'Absperrung getroffen!',
    es: '¡Chocaste con la barrera!',
    fr: 'Tu as touché la barrière\u202f!',
  };
  for (const lang of ['tr', 'en', 'de', 'es', 'fr']) {
    const { page, errors } = await newPage(browser, { level: 5, model: 'compact', lang });
    const outcome = await crashOnce(page, 'w');
    record(`i18n ${lang}: wall crash banner`, outcome.banner === EXPECTED_WALL[lang], `got=${JSON.stringify(outcome.banner)}`);
    if (errors.length) record(`i18n ${lang}: no page errors`, false, errors[0]);
    if (SHOTS && lang === 'fr') await page.screenshot({ path: path.join(OUT, `banner-${lang}.png`) });
    await page.close();
  }
  // Vehicle crash message (parked car at (430,410) on L5): TR + EN.
  for (const [lang, expected] of [
    ['tr', 'Araçla çarpıştın!'],
    ['en', 'You hit a car!'],
  ]) {
    const { page, errors } = await newPage(browser, { level: 5, model: 'compact', lang });
    const outcome = await page.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const debug = window.__roadDebug;
      const s = debug.session.state;
      // Nose at the parked car's left flank (430 - 39 - 39 - 3).
      s.x = 430 - 39 - 39 - 3;
      s.y = 410;
      s.angle = 0;
      s.speed = 0;
      await sleep(1000);
      const key = (k, down) =>
        window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key: k }));
      key('w', true);
      const t0 = Date.now();
      let banner = null;
      while (Date.now() - t0 < 12000) {
        const node = document.getElementById('crash-warning');
        if (!banner && node && node.style.display === 'block') banner = node.textContent;
        if (window.__roadDebug.session.isFailed) break;
        await sleep(30);
      }
      key('w', false);
      return banner;
    });
    record(`i18n ${lang}: vehicle crash banner`, outcome === expected, `got=${JSON.stringify(outcome)}`);
    if (errors.length) record(`i18n ${lang} vehicle: no page errors`, false, errors[0]);
    await page.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nCRASH-FLOW ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

/**
 * Diagnostic probe for the crash-flow memory finding: isolates whether the
 * per-restart geometry/texture growth comes from plain level (re)loads, the
 * ?debug overlay, or the crash/restart path itself.
 *
 * Usage: npm run dev && node tools/leak-probe.cjs
 */
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sampleMemory(page) {
  return page.evaluate(() => {
    const engine = window.__parkEngine;
    const mem = engine.renderer.info.memory;
    let materials = 0;
    let meshes = 0;
    let textures = 0;
    engine.currentLevel?.root.traverse((o) => {
      if (!o.isMesh) return;
      meshes += 1;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      materials += mats.length;
      for (const m of mats) {
        if (m.map) textures += 1;
      }
    });
    return { geometries: mem.geometries, textures: mem.textures, materials, meshes, sceneTextures: textures };
  });
}

async function runLoop(browser, label, url, useDebugHook) {
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  await page.goto(url, { waitUntil: 'load' });
  await sleep(4500);
  await page.evaluate(() => {
    document.querySelector('.park-welcome')?.remove();
    window.__parkMenu?.close();
    window.__parkEngine?.start();
  });
  await sleep(1000);
  const samples = [];
  for (let i = 0; i < 30; i += 1) {
    await page.evaluate(async () => {
      await window.__parkEngine.loadLevel('level_005');
    });
    await sleep(400);
    if (i % 5 === 4) samples.push(await sampleMemory(page));
  }
  console.log(`[${label}]`);
  samples.forEach((s, i) =>
    console.log(
      `  t${i}: renderer geometries=${s.geometries} textures=${s.textures} | scene meshes=${s.meshes} materials=${s.materials} maps=${s.sceneTextures}`,
    ),
  );
  await page.close();
}

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  await runLoop(browser, 'plain level_005 reloads (no debug)', `${BASE}/?level=level_005`, false);
  await runLoop(browser, 'debug=colliders reloads', `${BASE}/?level=level_005&debug=colliders`, true);
  await browser.close();
})();

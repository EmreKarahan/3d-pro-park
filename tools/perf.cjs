/**
 * Render budget audit (task 7).
 *
 * Loads a level, lets it render, then reads `renderer.info.render`
 * (calls / triangles) and the memory counters. Writes a table and, with
 * SHOTS=1, a screenshot per level for a before/after visual diff.
 *
 * Usage: npm run dev && node tools/perf.cjs
 * Env: BASE_URL, CHROME_PATH, LEVELS=1,20,36, SHOTS=0, LABEL=before.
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
const LABEL = process.env.LABEL || 'before';
const OUT = path.join(__dirname, 'shots');
const LEVELS = (process.env.LEVELS || '1,20,36,41').split(',').map((n) => Number(n.trim()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MEASURE = () => {
  const engine = window.__parkEngine;
  const renderer = engine.renderer;
  const info = renderer.info;
  const stats = { calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures };
  // Count visible meshes as a sanity check for the batching pass.
  let meshes = 0;
  let instanced = 0;
  engine.scene.traverse((o) => {
    if (o.isInstancedMesh) instanced += 1;
    else if (o.isMesh) meshes += 1;
  });
  stats.meshes = meshes;
  stats.instancedMeshes = instanced;
  stats.programs = renderer.info.programs ? renderer.info.programs.length : 0;
  return stats;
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

  const rows = [];
  for (const n of LEVELS) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 560 } });
    await page.goto(`${BASE}/?level=level_${String(n).padStart(3, '0')}&touch=0`, { waitUntil: 'load' });
    await sleep(3800);
    await page.evaluate(() => window.__parkMenu && window.__parkMenu.close());
    await sleep(1200);
    const stats = await page.evaluate(MEASURE);
    rows.push({ level: n, ...stats });
    console.log(
      `L${String(n).padStart(2, '0')} calls=${stats.calls} tris=${stats.triangles} meshes=${stats.meshes} instanced=${stats.instancedMeshes} geo=${stats.geometries} tex=${stats.textures}`,
    );
    if (SHOTS) {
      await page.screenshot({ path: path.join(OUT, `perf_${LABEL}_L${String(n).padStart(2, '0')}.png`) });
    }
    await page.close();
  }
  await browser.close();

  const avgCalls = rows.reduce((sum, r) => sum + r.calls, 0) / rows.length;
  const maxCalls = Math.max(...rows.map((r) => r.calls));
  const avgTris = Math.round(rows.reduce((sum, r) => sum + r.triangles, 0) / rows.length);
  console.log(`\nPERF ${LABEL}: avgCalls=${avgCalls.toFixed(0)} maxCalls=${maxCalls} avgTris=${avgTris}`);
  fs.writeFileSync(
    path.join(OUT, `perf_${LABEL}.json`),
    JSON.stringify({ label: LABEL, rows, avgCalls: +avgCalls.toFixed(1), avgTris }, null, 2),
  );
  if (maxCalls >= 250) {
    console.log('TARGET MISSED (>= 250 draw calls)');
    process.exitCode = 1;
  } else {
    console.log('TARGET MET (< 250 draw calls)');
  }
})();

/**
 * Car lamp diagnostics (temporary): raw GLB vs painted render + lamp symmetry
 * audit across all six models. Writes screenshots to tools/shots/diag/.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5911';
const OUT = path.join(__dirname, 'shots', 'diag');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 560, height: 560 } });
  page.on('console', (m) => { const t = m.text(); if (t.includes('road-car')) console.log('  |', t); });
  page.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await page.goto(`${BASE}/__diag.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__diag && window.__diag.ready, null, { timeout: 20000 });
  const models = await page.evaluate(() => window.__diagModels || null);
  const list = await page.evaluate(async () => {
    const { vehicleRegistry } = await import('/src/garage/VehicleRegistry.ts');
    return vehicleRegistry.getVehicles().map((v) => ({ id: v.id, url: v.modelUrl, color: v.defaultColor, name: v.name }));
  });
  console.log('MODELS', list.map((m) => `${m.id}=${m.url}`).join(' '));

  const audit = {};
  for (const m of list) {
    const a = await page.evaluate((url) => window.__diag.lampAudit(url), m.url);
    audit[m.id] = a;
    const rows = Object.entries(a.stats || {}).map(([k, v]) => `${k} L=${v.left} R=${v.right}`);
    console.log(`AUDIT ${m.id} yaw=${(a.yaw ?? 0).toFixed(2)} ${rows.join(' | ') || a.error}`);
    for (const view of ['top', 'front', 'back', 'left', 'iso']) {
      await page.evaluate((url) => window.__diag.setupRaw(url), m.url);
      await page.evaluate((v) => window.__diag.frame(v), view);
      const data = await page.evaluate(() => window.__diag.renderNow());
      fs.writeFileSync(path.join(OUT, `raw_${m.id}_${view}.png`), Buffer.from(data.split(',')[1], 'base64'));
    }
    for (const view of ['top', 'front', 'back', 'iso']) {
      await page.evaluate(([id, color]) => window.__diag.setupPainted(id, color), [m.id, m.color]);
      await page.evaluate((v) => window.__diag.frame(v), view);
      const data = await page.evaluate(() => window.__diag.renderNow());
      fs.writeFileSync(path.join(OUT, `painted_${m.id}_${view}.png`), Buffer.from(data.split(',')[1], 'base64'));
    }
  }
  fs.writeFileSync(path.join(OUT, 'audit.json'), JSON.stringify(audit, null, 2));
  await browser.close();
  console.log('DIAG_DONE');
})();

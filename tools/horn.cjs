/**
 * Horn verification (real Chrome + real WebAudio).
 *
 * Boots the game, then drives the on-screen wheel horn pad with real pointer
 * events and asserts the *audio graph*, not just the DOM state:
 *   - the manifest sample loads over HTTP and decodes,
 *   - a tap starts the sample voice immediately (no network wait),
 *   - press-and-hold keeps it sounding, release stops it,
 *   - rapid taps never stack voices and never throw,
 *   - the pad never starts a steering drag,
 *   - every garage car can honk after being selected.
 *
 * Usage: npm run dev && node tools/horn.cjs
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
  if (await level.count()) {
    await level.click();
  }
  await sleep(1600);
}

const diagnostics = (page) => page.evaluate(() => window.__parkAudio?.hornDiagnostics ?? null);

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  const page = await browser.newPage({ viewport: { width: 874, height: 402 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await boot(page);

  // 1. The sample is served and decodable by the browser.
  const asset = await page.evaluate(async () => {
    const url = new URL('assets/audio/dragon-studio-car-honk-386166.mp3', document.baseURI).href;
    const response = await fetch(url);
    const bytes = await response.arrayBuffer();
    return { url, status: response.status, type: response.headers.get('content-type'), bytes: bytes.byteLength };
  });
  record(
    'horn mp3 is reachable',
    asset.status === 200 && asset.bytes > 30000,
    `${asset.status} ${asset.type} ${asset.bytes} B ${asset.url}`,
  );

  const loaded = await page.evaluate(() => window.__parkAudio.preloadHorn());
  const afterPreload = await diagnostics(page);
  record(
    'horn mp3 decodes to a buffer',
    loaded === true && afterPreload.sampleLoaded && !afterPreload.sampleLoadFailed,
    JSON.stringify(afterPreload),
  );

  const horn = page.locator('[data-input="horn"]');
  const box = await horn.boundingBox();
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  // 2. Quick tap: sample voice starts right away and stops after the minimum beep.
  const before = (await diagnostics(page)).samplePlayCount;
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  const duringTap = await diagnostics(page);
  await page.mouse.up();
  await sleep(300);
  const afterTap = await diagnostics(page);
  record(
    'tap plays the recorded horn immediately',
    duringTap.kind === 'sample' && duringTap.samplePlayCount === before + 1,
    `during=${JSON.stringify(duringTap)}`,
  );
  record(
    'tap releases cleanly (no sticky voice)',
    afterTap.samplePlaying === false && afterTap.synthPlaying === false,
    `after=${JSON.stringify(afterTap)}`,
  );

  // 3. Hold keeps the voice alive; the wheel must not move.
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await sleep(420);
  const duringHold = await diagnostics(page);
  const steerDuringHold = await page.evaluate(
    () => document.querySelector('[data-input="steer"]')?.getAttribute('aria-valuenow'),
  );
  await page.mouse.up();
  await sleep(250);
  const afterHold = await diagnostics(page);
  record(
    'press-and-hold sustains the horn',
    duringHold.kind === 'sample' && duringHold.samplePlaying === true,
    JSON.stringify(duringHold),
  );
  record(
    'horn press does not steer the wheel',
    Number(steerDuringHold) === 0,
    `aria-valuenow=${steerDuringHold}`,
  );
  record(
    'release stops the held horn',
    afterHold.samplePlaying === false,
    JSON.stringify(afterHold),
  );

  // 4. Rapid taps: every press restarts exactly one voice, never stacks.
  const rapidBefore = (await diagnostics(page)).samplePlayCount;
  const gesture = await page.evaluate(async ({ x, y }) => {
    const node = document.querySelector('[data-input="horn"]');
    const pointer = (type) =>
      node.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 7,
          pointerType: 'touch',
          clientX: x,
          clientY: y,
          isPrimary: true,
        }),
      );
    const audio = window.__parkAudio;
    const stacks = [];
    for (let i = 0; i < 8; i += 1) {
      pointer('pointerdown');
      await new Promise((r) => setTimeout(r, 45));
      stacks.push(audio.hornDiagnostics.samplePlaying ? 1 : 0);
      pointer('pointerup');
      await new Promise((r) => setTimeout(r, 45));
    }
    return { stacks, diagnostics: audio.hornDiagnostics };
  }, center);
  await sleep(300);
  const rapidAfter = await diagnostics(page);
  record(
    'eight rapid taps each play one voice (no error)',
    gesture.stacks.every((n) => n === 1) &&
      rapidAfter.samplePlayCount === rapidBefore + 8,
    `count ${rapidBefore} -> ${rapidAfter.samplePlayCount}`,
  );
  record(
    'rapid taps leave no stuck voices',
    rapidAfter.samplePlaying === false && rapidAfter.synthPlaying === false,
    JSON.stringify(rapidAfter),
  );

  // 5. Every garage car can honk.
  const ids = await page.evaluate(() => {
    const registry = window.__parkVehicleRegistry;
    return registry ? registry.getVehicles().map((vehicle) => vehicle.id) : [];
  });
  let carFailures = [];
  for (const id of ids) {
    await page.evaluate((vehicleId) => window.__parkEngine.setVehicleId(vehicleId), id);
    await sleep(900);
    const beforeCar = (await diagnostics(page)).samplePlayCount;
    const carBox = await horn.boundingBox();
    await page.mouse.move(carBox.x + carBox.width / 2, carBox.y + carBox.height / 2);
    await page.mouse.down();
    const carDuring = await diagnostics(page);
    await page.mouse.up();
    await sleep(220);
    const carAfter = await diagnostics(page);
    if (carDuring.kind !== 'sample' || carAfter.samplePlayCount !== beforeCar + 1) {
      carFailures.push(`${id}: ${JSON.stringify({ carDuring, carAfter })}`);
    }
  }
  record(
    'every car honks from the wheel pad',
    carFailures.length === 0,
    carFailures.length ? carFailures.join('; ') : `${ids.join(', ')}`,
  );

  const final = await diagnostics(page);
  record(
    'audio context stayed running with no page errors',
    (await page.evaluate(() => window.__parkAudio.isRunning)) === true && errors.length === 0,
    errors.length ? errors.slice(0, 2).join(' | ') : JSON.stringify(final),
  );

  // 6. Missing sample: the press must still beep (synth fallback), not wait.
  const offline = await browser.newPage({ viewport: { width: 874, height: 402 } });
  await offline.route('**/dragon-studio-car-honk-386166.mp3', (route) => route.abort());
  await boot(offline);
  const offlineHorn = offline.locator('[data-input="horn"]');
  const offlineBox = await offlineHorn.boundingBox();
  await offline.mouse.move(offlineBox.x + offlineBox.width / 2, offlineBox.y + offlineBox.height / 2);
  await offline.mouse.down();
  const offlineDuring = await offline.evaluate(() => window.__parkAudio.hornDiagnostics);
  await offline.mouse.up();
  await sleep(250);
  record(
    'missing sample falls back to the synth horn instantly',
    offlineDuring.kind === 'synth' && offlineDuring.sampleLoadFailed === true,
    JSON.stringify(offlineDuring),
  );
  await offline.close();

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nHORN ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

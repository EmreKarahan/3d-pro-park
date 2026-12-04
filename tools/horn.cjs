/**
 * Horn verification (real Chrome + real WebAudio).
 *
 * Boots the game, drives the on-screen wheel horn pad with real pointer events
 * and measures the ACTUAL signal on the SFX bus with an AnalyserNode — a node
 * that is "playing" but silent (bad asset, blocked context, zero gain) fails.
 *
 * Scenarios:
 *   1. manifest sample loads over HTTP and decodes
 *   2. tap -> recorded horn audible immediately
 *   3. press-and-hold sustains, release stops, wheel does not steer
 *   4. eight rapid taps: one voice each, no stuck voices
 *   5. every garage car honks after being selected
 *   6. missing sample file -> synth horn still audible
 *   7. blocked/suspended Web Audio -> <audio> element fallback still audible
 *
 * Usage: npm run dev && node tools/horn.cjs
 */
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HORN_MP3 = 'dragon-studio-car-honk-386166.mp3';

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
  await sleep(1600);
}

/** Taps the SFX bus and records peak levels over time. */
async function startMeter(page) {
  await page.evaluate(() => {
    const audio = window.__parkAudio;
    const ctx = audio.context;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    audio.sfxBus.connect(analyser);
    const sink = ctx.createGain();
    sink.gain.value = 0;
    analyser.connect(sink).connect(ctx.destination);
    const data = new Float32Array(analyser.fftSize);
    const meter = { peak: 0, timer: 0 };
    meter.timer = setInterval(() => {
      analyser.getFloatTimeDomainData(data);
      for (let i = 0; i < data.length; i += 1) {
        const v = Math.abs(data[i]);
        if (v > meter.peak) meter.peak = v;
      }
    }, 8);
    window.__hornMeter = meter;
  });
}

const readMeter = (page) =>
  page.evaluate(() => {
    clearInterval(window.__hornMeter.timer);
    const peak = window.__hornMeter.peak;
    window.__hornMeter = null;
    return +peak.toFixed(3);
  });

const centerOf = async (locator) => {
  const box = await locator.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const errors = [];

  // ---------------------------------------------------------------- main page
  const page = await browser.newPage({ viewport: { width: 874, height: 402 } });
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await boot(page);

  const asset = await page.evaluate(async (file) => {
    const url = new URL(`assets/audio/${file}`, document.baseURI).href;
    const response = await fetch(url);
    const bytes = await response.arrayBuffer();
    return {
      url,
      status: response.status,
      type: response.headers.get('content-type'),
      bytes: bytes.byteLength,
    };
  }, HORN_MP3);
  record(
    'horn mp3 is reachable',
    asset.status === 200 && asset.bytes > 30000,
    `${asset.status} ${asset.type} ${asset.bytes} B`,
  );

  const loaded = await page.evaluate(() => window.__parkAudio.preloadHorn());
  const afterPreload = await page.evaluate(() => window.__parkAudio.hornDiagnostics);
  record(
    'horn mp3 decodes to a buffer',
    loaded === true && afterPreload.sampleLoaded && !afterPreload.sampleLoadFailed,
    JSON.stringify(afterPreload),
  );

  const horn = page.locator('[data-input="horn"]');
  const center = await centerOf(horn);

  // 2. Quick tap: real audible signal, sample voice, clean release.
  await startMeter(page);
  const before = (await page.evaluate(() => window.__parkAudio.hornDiagnostics)).samplePlayCount;
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  const duringTap = await page.evaluate(() => window.__parkAudio.hornDiagnostics);
  await page.mouse.up();
  await sleep(450);
  const tapPeak = await readMeter(page);
  const afterTap = await page.evaluate(() => window.__parkAudio.hornDiagnostics);
  record(
    'tap plays the recorded horn immediately',
    duringTap.kind === 'sample' && duringTap.samplePlayCount === before + 1,
    `during=${JSON.stringify(duringTap)}`,
  );
  record(
    'tap produces audible output (measured)',
    tapPeak > 0.1,
    `sfxBus peak=${tapPeak}`,
  );
  record(
    'tap releases cleanly (no sticky voice)',
    afterTap.samplePlaying === false && afterTap.synthPlaying === false && afterTap.mediaPlaying === false,
    `after=${JSON.stringify(afterTap)}`,
  );

  // 3. Hold keeps the voice alive; the wheel must not move.
  await startMeter(page);
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await sleep(420);
  const duringHold = await page.evaluate(() => window.__parkAudio.hornDiagnostics);
  const steerDuringHold = await page.evaluate(
    () => document.querySelector('[data-input="steer"]')?.getAttribute('aria-valuenow'),
  );
  await page.mouse.up();
  await sleep(300);
  const holdPeak = await readMeter(page);
  const afterHold = await page.evaluate(() => window.__parkAudio.hornDiagnostics);
  record(
    'press-and-hold sustains the horn',
    duringHold.kind === 'sample' && duringHold.samplePlaying === true && holdPeak > 0.1,
    `peak=${holdPeak} ${JSON.stringify(duringHold)}`,
  );
  record(
    'horn press does not steer the wheel',
    Number(steerDuringHold) === 0,
    `aria-valuenow=${steerDuringHold}`,
  );
  record('release stops the held horn', afterHold.samplePlaying === false, JSON.stringify(afterHold));

  // 4. Rapid taps: every press restarts exactly one voice, never stacks.
  const rapidBefore = (await page.evaluate(() => window.__parkAudio.hornDiagnostics)).samplePlayCount;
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
    const stacks = [];
    for (let i = 0; i < 8; i += 1) {
      pointer('pointerdown');
      await new Promise((r) => setTimeout(r, 45));
      stacks.push(window.__parkAudio.hornDiagnostics.samplePlaying ? 1 : 0);
      pointer('pointerup');
      await new Promise((r) => setTimeout(r, 45));
    }
    return stacks;
  }, center);
  await sleep(350);
  const rapidAfter = await page.evaluate(() => window.__parkAudio.hornDiagnostics);
  record(
    'eight rapid taps each play one voice',
    gesture.every((n) => n === 1) && rapidAfter.samplePlayCount === rapidBefore + 8,
    `count ${rapidBefore} -> ${rapidAfter.samplePlayCount}`,
  );
  record(
    'rapid taps leave no stuck voices',
    rapidAfter.samplePlaying === false && rapidAfter.synthPlaying === false && rapidAfter.mediaPlaying === false,
    JSON.stringify(rapidAfter),
  );

  // 5. Every garage car can honk.
  const ids = await page.evaluate(() =>
    window.__parkVehicleRegistry.getVehicles().map((vehicle) => vehicle.id),
  );
  const carFailures = [];
  for (const id of ids) {
    await page.evaluate((vehicleId) => window.__parkEngine.setVehicleId(vehicleId), id);
    await sleep(900);
    await startMeter(page);
    const carBefore = (await page.evaluate(() => window.__parkAudio.hornDiagnostics)).samplePlayCount;
    const carBox = await centerOf(horn);
    await page.mouse.move(carBox.x, carBox.y);
    await page.mouse.down();
    await sleep(250);
    await page.mouse.up();
    await sleep(300);
    const peak = await readMeter(page);
    const carAfter = await page.evaluate(() => window.__parkAudio.hornDiagnostics);
    if (!(peak > 0.1) || carAfter.samplePlayCount !== carBefore + 1) {
      carFailures.push(`${id}: peak=${peak} ${JSON.stringify(carAfter)}`);
    }
  }
  record(
    'every car honks from the wheel pad (measured)',
    carFailures.length === 0,
    carFailures.length ? carFailures.join('; ') : ids.join(', '),
  );

  // 6. Missing sample: the press must still beep (synth fallback).
  const offline = await browser.newPage({ viewport: { width: 874, height: 402 } });
  await offline.route(`**/${HORN_MP3}`, (route) => route.abort());
  await boot(offline);
  await startMeter(offline);
  const offlineCenter = await centerOf(offline.locator('[data-input="horn"]'));
  await offline.mouse.move(offlineCenter.x, offlineCenter.y);
  await offline.mouse.down();
  const offlineDuring = await offline.evaluate(() => window.__parkAudio.hornDiagnostics);
  await offline.mouse.up();
  await sleep(350);
  const offlinePeak = await readMeter(offline);
  record(
    'missing sample falls back to the synth horn (measured)',
    offlineDuring.kind === 'synth' && offlineDuring.sampleLoadFailed === true && offlinePeak > 0.05,
    `peak=${offlinePeak} ${JSON.stringify(offlineDuring)}`,
  );
  await offline.close();

  // 7. Blocked Web Audio (in-app browser/WebView): media element takes over.
  const blocked = await browser.newPage({ viewport: { width: 874, height: 402 } });
  await boot(blocked);
  await blocked.evaluate(async () => {
    const audio = window.__parkAudio;
    await audio.suspend();
    // A context that never resumes stands in for a blocked/restricted WebView.
    AudioContext.prototype.resume = () => new Promise(() => {});
  });
  await startMeter(blocked);
  const blockedCenter = await centerOf(blocked.locator('[data-input="horn"]'));
  await blocked.mouse.move(blockedCenter.x, blockedCenter.y);
  await blocked.mouse.down();
  await sleep(400);
  const blockedDuring = await blocked.evaluate(() => {
    const audio = window.__parkAudio;
    return {
      diagnostics: audio.hornDiagnostics,
      elementPlaying: !!audio.fallbackAudio && !audio.fallbackAudio.paused,
      elementTime: audio.fallbackAudio ? +audio.fallbackAudio.currentTime.toFixed(2) : null,
      elementVolume: audio.fallbackAudio ? +audio.fallbackAudio.volume.toFixed(2) : null,
    };
  });
  await blocked.mouse.up();
  record(
    'blocked Web Audio falls back to the <audio> element',
    blockedDuring.elementPlaying === true &&
      blockedDuring.elementTime > 0 &&
      blockedDuring.elementVolume > 0,
    JSON.stringify(blockedDuring),
  );
  await blocked.close();

  // --------------------------------------------------------------- final state
  record(
    'no page errors during the whole run',
    errors.length === 0,
    errors.length ? errors.slice(0, 2).join(' | ') : 'clean',
  );

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nHORN ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

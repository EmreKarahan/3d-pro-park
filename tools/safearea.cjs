/**
 * Safe-area audit for the game HUD + touch controls (task 1).
 *
 * Emulates a landscape phone notch by injecting the CSS safe-area variables
 * (`?sai=r62,t0,b21,l0`) — the same variables every UI element now offsets
 * from — then measures every HUD/control rect against the resulting safe box.
 *
 * Usage:
 *   npm run dev            # terminal 1
 *   node tools/safearea.cjs
 *
 * Env: BASE_URL, CHROME_PATH, SHOTS=0.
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
const chromePath = CHROME_CANDIDATES.find((candidate) => fs.existsSync(candidate));
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5199';
const SHOTS = process.env.SHOTS !== '0';
const OUT = process.env.OUT || path.join(__dirname, 'shots');

/** Landscape iPhone profiles: viewport + emulated safe-area insets (px). */
const PROFILES = [
  { name: 'iphone-17', w: 874, h: 402, insets: { t: 0, r: 62, b: 21, l: 0 } },
  { name: 'iphone-air', w: 932, h: 430, insets: { t: 0, r: 66, b: 21, l: 0 } },
  { name: 'iphone-17-pro-max', w: 956, h: 440, insets: { t: 0, r: 68, b: 21, l: 0 } },
  { name: 'iphone-14', w: 844, h: 390, insets: { t: 0, r: 47, b: 21, l: 0 } },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function saiParam(insets) {
  return `t:${insets.t},r:${insets.r},b:${insets.b},l:${insets.l}`;
}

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
  let failures = 0;

  for (const profile of PROFILES) {
    const page = await browser.newPage({ viewport: { width: profile.w, height: profile.h } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(
      `${BASE}/?level=level_001&sai=${encodeURIComponent(saiParam(profile.insets))}`,
      { waitUntil: 'load' },
    );
    await sleep(4200);
    await page.evaluate(() => window.__parkMenu && window.__parkMenu.close());
    await sleep(500);

    const report = await page.evaluate(() => {
      const cs = getComputedStyle(document.documentElement);
      const px = (name) => parseFloat(cs.getPropertyValue(name)) || 0;
      const insets = {
        top: px('--sai-top'),
        right: px('--sai-right'),
        bottom: px('--sai-bottom'),
        left: px('--sai-left'),
      };
      const safe = {
        left: insets.left,
        top: insets.top,
        right: innerWidth - insets.right,
        bottom: innerHeight - insets.bottom,
      };
      const pick = (selector, label) => {
        const el = document.querySelector(selector);
        if (!el) return { label, missing: true };
        const r = el.getBoundingClientRect();
        return {
          label,
          left: +r.left.toFixed(1),
          top: +r.top.toFixed(1),
          right: +r.right.toFixed(1),
          bottom: +r.bottom.toFixed(1),
          w: +r.width.toFixed(1),
          h: +r.height.toFixed(1),
        };
      };
      let camera = { label: 'camera', missing: true };
      for (const btn of document.querySelectorAll('#ui-root button')) {
        if (btn.textContent && btn.textContent.includes('Kamera')) {
          const r = btn.getBoundingClientRect();
          camera = {
            label: 'camera',
            left: +r.left.toFixed(1),
            top: +r.top.toFixed(1),
            right: +r.right.toFixed(1),
            bottom: +r.bottom.toFixed(1),
            w: +r.width.toFixed(1),
            h: +r.height.toFixed(1),
          };
          break;
        }
      }
      const items = [
        camera,
        pick('.park-hud', 'hud-row'),
        pick('.park-hud__pill', 'level-pill'),
        pick('.park-hud__pill--button', 'menu-button'),
        pick('#road-hud', 'timer'),
        pick('.park-input-wheel', 'steer-wheel'),
        pick('.park-input-right', 'right-controls'),
        pick('[data-input="gear-d"]', 'gear-d'),
        pick('[data-input="brake"]', 'brake'),
        pick('[data-input="gas"]', 'gas'),
      ];
      return {
        insets,
        safe,
        items: items.filter((i) => !i.missing),
        missing: items.filter((i) => i.missing).map((i) => i.label),
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth,
        innerHeight,
      };
    });

    for (const item of report.items) {
      const tolerances = { eps: 0.75 };
      const violations = [];
      if (item.left < report.safe.left - tolerances.eps) {
        violations.push(`left ${item.left} < ${report.safe.left}`);
      }
      if (item.top < report.safe.top - tolerances.eps) {
        violations.push(`top ${item.top} < ${report.safe.top}`);
      }
      if (item.right > report.safe.right + tolerances.eps) {
        violations.push(`right ${item.right} > ${report.safe.right}`);
      }
      if (item.bottom > report.safe.bottom + tolerances.eps) {
        violations.push(`bottom ${item.bottom} > ${report.safe.bottom}`);
      }
      const ok = violations.length === 0;
      if (!ok) failures += 1;
      rows.push({ profile: profile.name, item: item.label, ok, detail: violations.join('; ') });
    }
    if (report.scrollWidth > report.innerWidth + 1) {
      failures += 1;
      rows.push({
        profile: profile.name,
        item: 'page',
        ok: false,
        detail: `horizontal scroll ${report.scrollWidth} > ${report.innerWidth}`,
      });
    }
    if (report.missing.length) {
      rows.push({
        profile: profile.name,
        item: 'missing',
        ok: false,
        detail: report.missing.join(', '),
      });
      failures += 1;
    }

    if (SHOTS) {
      await page.screenshot({ path: path.join(OUT, `safearea_${profile.name}.png`) });
    }
    if (errors.length) {
      rows.push({ profile: profile.name, item: 'pageerror', ok: false, detail: errors[0] });
      failures += 1;
    }
    await page.close();
  }

  await browser.close();

  const header = ['profile', 'element', 'ok', 'detail'];
  console.log(header.join(' | '));
  for (const row of rows) {
    console.log([row.profile, row.item, row.ok ? 'PASS' : 'FAIL', row.detail].join(' | '));
  }
  const checks = rows.filter((row) => row.item !== 'missing');
  console.log(
    `\nSAFEAREA ${failures === 0 ? 'PASS' : 'FAIL'} — ${checks.length - failures} ok, ${failures} issue(s)`,
  );
  if (failures > 0) process.exitCode = 1;
})();

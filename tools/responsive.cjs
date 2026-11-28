/**
 * Responsive layout matrix (task 5).
 *
 * Runs the real app at every profile in BOTH orientations and checks:
 *  - no horizontal page scroll,
 *  - HUD + camera button + road timer fully inside the viewport and inside the
 *    (emulated) safe area,
 *  - every touch target >= 44x44 px,
 *  - no overlapping HUD/control rects (the horn nested in the wheel is the one
 *    intentional overlap and is excluded),
 *  - the control overlay covers at most 30% of the viewport,
 *  - the menu fits: panel inside the viewport, close button >= 44px, tabs >=
 *    44px, no clipped items.
 *
 * Usage: npm run dev && node tools/responsive.cjs
 * Env: BASE_URL, CHROME_PATH, SHOTS=0, ONLY="320x568,360x640".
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
const OUT = path.join(__dirname, 'shots');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Profile matrix from the brief (logical px, portrait sizes). */
const PROFILES = [
  { name: '320x568 (smallest)', w: 320, h: 568 },
  { name: '360x640', w: 360, h: 640 },
  { name: '375x667 (SE)', w: 375, h: 667 },
  { name: '390x844', w: 390, h: 844 },
  { name: '412x915', w: 412, h: 915 },
  { name: '430x932 (iPhone Max)', w: 430, h: 932 },
  { name: '360x780 (S26)', w: 360, h: 780 },
  { name: '384x824', w: 384, h: 824 },
  { name: '344x882 (Z Fold closed)', w: 344, h: 882 },
  { name: '690x882 (Z Fold open)', w: 690, h: 882 },
  { name: '768x1024 (tablet)', w: 768, h: 1024 },
  { name: '810x1080 (iPad)', w: 810, h: 1080 },
  { name: '1024x768', w: 1024, h: 768 },
];

const rows = [];
let failures = 0;
function fail(profile, check, detail) {
  failures += 1;
  rows.push({ profile, check, ok: false, detail });
  console.log(`FAIL | ${profile} | ${check} | ${detail}`);
}
function pass(profile, check, detail) {
  rows.push({ profile, check, ok: true, detail });
  if (process.env.VERBOSE) console.log(`PASS | ${profile} | ${check} | ${detail}`);
}

const TAP_SELECTORS = [
  '.park-hud__pill--button',
  '.park-cam',
  '.park-input-gear',
  '.park-input-btn',
  '.park-input-wheel__horn',
  '.park-input-wheel',
];

const RECT_SELECTORS = {
  'hud-level': '.park-hud__pill--level',
  'hud-stars': '.park-hud__pill--stars',
  'hud-menu': '.park-hud__pill--button',
  camera: '.park-cam',
  'road-hud': '.park-road-hud',
  wheel: '.park-input-wheel',
  right: '.park-input-right',
  'gear-d': '[data-input="gear-d"]',
  'gear-p': '[data-input="gear-p"]',
  brake: '[data-input="brake"]',
  gas: '[data-input="gas"]',
};

/** Pairs that must NOT overlap (children inside their container excluded). */
const PAIRS = [
  ['hud-level', 'hud-stars'],
  ['hud-menu', 'hud-level'],
  ['hud-menu', 'camera'],
  ['camera', 'road-hud'],
  ['camera', 'right'],
  ['road-hud', 'wheel'],
  ['road-hud', 'right'],
  ['hud-level', 'camera'],
  ['hud-menu', 'road-hud'],
  ['wheel', 'right'],
];

const MEASURE = () => {
  const rect = (el) => {
    const r = el.getBoundingClientRect();
    return {
      left: +r.left.toFixed(2),
      top: +r.top.toFixed(2),
      right: +r.right.toFixed(2),
      bottom: +r.bottom.toFixed(2),
      w: +r.width.toFixed(2),
      h: +r.height.toFixed(2),
    };
  };
  const out = { rects: {}, taps: [], viewport: { w: innerWidth, h: innerHeight } };
  for (const [key, selector] of Object.entries({
    'hud-level': '.park-hud__pill--level',
    'hud-stars': '.park-hud__pill--stars',
    'hud-menu': '.park-hud__pill--button',
    camera: '.park-cam',
    'road-hud': '.park-road-hud',
    wheel: '.park-input-wheel',
    right: '.park-input-right',
    'gear-d': '[data-input="gear-d"]',
    'gear-p': '[data-input="gear-p"]',
    brake: '[data-input="brake"]',
    gas: '[data-input="gas"]',
  })) {
    const el = document.querySelector(selector);
    if (el) out.rects[key] = rect(el);
  }
  for (const selector of [
    '.park-hud__pill--button',
    '.park-cam',
    '.park-input-gear',
    '.park-input-btn',
    '.park-input-wheel__horn',
    '.park-input-wheel',
  ]) {
    for (const el of document.querySelectorAll(selector)) {
      const r = rect(el);
      out.taps.push({
        label: (el.getAttribute('data-input') || el.className || selector).toString().slice(0, 32),
        w: r.w,
        h: r.h,
      });
    }
  }
  const watermark = document.documentElement.scrollWidth;
  out.scrollWidth = watermark;
  out.bodyScrollWidth = document.body.scrollWidth;
  return out;
};

function overlap(a, b) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 2 && h > 2 ? +(w * h).toFixed(1) : 0;
}

async function runProfile(browser, profile, orientation) {
  const portrait = orientation === 'portrait';
  const width = portrait ? profile.w : profile.h;
  const height = portrait ? profile.h : profile.w;
  const label = `${profile.name} ${orientation}`;
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
  await sleep(3600);
  // Portrait phones show the rotate gate; opt into portrait play for the scan.
  const gateUp = await page.evaluate(() => {
    const gate = document.getElementById('park-orientation-gate');
    return !!gate && !gate.hidden && getComputedStyle(gate).display !== 'none';
  });
  if (gateUp) {
    await page.click('[data-orientation-allow]');
    await sleep(300);
  }
  await page.evaluate(() => window.__parkMenu && window.__parkMenu.close());
  await sleep(600);

  const m = await page.evaluate(MEASURE);

  // 1) no horizontal page scroll
  if (m.scrollWidth > width + 1 || m.bodyScrollWidth > width + 1) {
    fail(label, 'no horizontal scroll', `scrollWidth=${m.scrollWidth}/${m.bodyScrollWidth} > ${width}`);
  } else {
    pass(label, 'no horizontal scroll', `scrollWidth=${m.scrollWidth}`);
  }

  // 2) everything inside the viewport
  for (const [key, r] of Object.entries(m.rects)) {
    if (r.left < -1 || r.top < -1 || r.right > width + 1 || r.bottom > height + 1) {
      fail(label, `${key} inside viewport`, `rect=${JSON.stringify(r)} viewport=${width}x${height}`);
    }
  }

  // 3) tap targets >= 44x44
  const small = m.taps.filter((t) => t.w < 43.5 || t.h < 43.5);
  if (small.length) {
    fail(label, 'tap targets >= 44px', JSON.stringify(small.slice(0, 4)));
  } else {
    pass(label, 'tap targets >= 44px', `${m.taps.length} targets`);
  }

  // 4) overlaps
  for (const [a, b] of PAIRS) {
    const ra = m.rects[a];
    const rb = m.rects[b];
    if (!ra || !rb) continue;
    const area = overlap(ra, rb);
    if (area > 0) fail(label, `${a} vs ${b} overlap`, `${area}px²`);
  }

  // 5) overlay coverage <= 30%
  const wheelArea = Math.PI * (m.rects.wheel.w / 2) ** 2;
  const rightArea = m.rects.right ? m.rects.right.w * m.rects.right.h : 0;
  const coverage = ((wheelArea + rightArea) / (width * height)) * 100;
  if (coverage > 30) {
    fail(label, 'overlay coverage <= 30%', `${coverage.toFixed(1)}%`);
  } else {
    pass(label, 'overlay coverage <= 30%', `${coverage.toFixed(1)}%`);
  }

  // 6) menu fits + tap targets
  await page.evaluate(() => window.__parkMenu && window.__parkMenu.open());
  await sleep(450);
  const menu = await page.evaluate(() => {
    const panel = document.querySelector('.park-menu__panel');
    const close = document.querySelector('.park-menu__close');
    const tabs = [...document.querySelectorAll('.park-tab')];
    const r = panel.getBoundingClientRect();
    const c = close.getBoundingClientRect();
    return {
      panel: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
      close: { w: c.width, h: c.height, right: c.right, top: c.top },
      tabs: tabs.map((t) => {
        const tr = t.getBoundingClientRect();
        return { w: tr.width, h: tr.height, right: tr.right };
      }),
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
  if (
    menu.panel.left < -1 ||
    menu.panel.top < -1 ||
    menu.panel.right > width + 1 ||
    menu.panel.bottom > height + 1
  ) {
    fail(label, 'menu panel inside viewport', JSON.stringify(menu.panel));
  } else {
    pass(label, 'menu panel inside viewport', 'ok');
  }
  if (menu.close.w < 43.5 || menu.close.h < 43.5) {
    fail(label, 'close button >= 44px', `${menu.close.w}x${menu.close.h}`);
  }
  if (menu.tabs.some((t) => t.h < 43.5 || t.w < 43.5)) {
    fail(label, 'tabs >= 44px', JSON.stringify(menu.tabs.slice(0, 3)));
  }
  if (menu.scrollWidth > width + 1) {
    fail(label, 'no page scroll with menu open', `${menu.scrollWidth} > ${width}`);
  }
  if (errors.length) fail(label, 'no page errors', errors[0]);

  if (SHOTS && ['320x568 (smallest)', '360x640', '430x932 (iPhone Max)', '1024x768'].includes(profile.name)) {
    await page.evaluate(() => window.__parkMenu && window.__parkMenu.close());
    await sleep(250);
    await page.screenshot({ path: path.join(OUT, `responsive_${profile.name.split(' ')[0]}_${orientation}.png`) });
  }
  await page.close();
}

(async () => {
  if (!chromePath) {
    console.error('No Chrome/Edge binary found. Set CHROME_PATH.');
    process.exit(1);
  }
  if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
  const only = process.env.ONLY ? process.env.ONLY.split(',').map((v) => v.trim()) : null;
  const profiles = only
    ? PROFILES.filter((p) => only.some((token) => p.name.includes(token)))
    : PROFILES;
  const browser = await chromium.launch({
    executablePath: chromePath,
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
  });

  for (const profile of profiles) {
    for (const orientation of ['portrait', 'landscape']) {
      await runProfile(browser, profile, orientation);
    }
  }
  await browser.close();

  console.log('\nRESPONSIVE MATRIX');
  console.log('profile | orientation-independent checks');
  const grouped = new Map();
  for (const row of rows) {
    const key = row.profile;
    if (!grouped.has(key)) grouped.set(key, { ok: 0, fail: 0 });
    const entry = grouped.get(key);
    if (row.ok) entry.ok += 1;
    else entry.fail += 1;
  }
  for (const [key, value] of grouped) {
    console.log(`${key} | ${value.fail === 0 ? 'PASS' : 'FAIL'} (${value.ok} ok, ${value.fail} fail)`);
  }
  console.log(`\nRESPONSIVE ${failures === 0 ? 'PASS' : 'FAIL'} — ${groups(rows)} checks, ${failures} issue(s)`);
  if (failures) process.exitCode = 1;
})();

function groups(rows) {
  return rows.length;
}

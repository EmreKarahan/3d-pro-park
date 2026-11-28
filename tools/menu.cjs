/**
 * Menu usability audit (tasks 2-3): scroll reset + sticky tabs, and the
 * short-screen garage/settings layout.
 *
 * Usage:
 *   npm run dev
 *   CHECK=scroll node tools/menu.cjs      # task 2
 *   CHECK=garage node tools/menu.cjs      # task 3
 *   CHECK=all node tools/menu.cjs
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
const CHECK = process.env.CHECK || 'all';
const SHOTS = process.env.SHOTS !== '0';
const OUT = path.join(__dirname, 'shots');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
}

async function boot(browser, width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
  await sleep(4200);
  await page.evaluate(() => window.__parkMenu && window.__parkMenu.open('levels'));
  await sleep(400);
  return { page, errors };
}

async function clickTab(page, label) {
  await page.evaluate((text) => {
    const tab = [...document.querySelectorAll('.park-tab')].find((el) => el.textContent.trim() === text);
    tab && tab.click();
  }, label);
  await sleep(250);
}

async function checkScroll(browser) {
  // Task 2 acceptance: scroll Levels 400px, switch to Settings at 360px height,
  // the first settings row must be fully visible and tabs must be pinned.
  const { page, errors } = await boot(browser, 780, 360);
  const scroll = await page.evaluate(() => {
    const body = document.querySelector('.park-menu__body');
    body.scrollTop = 400;
    return body.scrollHeight > body.clientHeight ? body.scrollTop : -1;
  });
  record('t2 levels scrollable to 400', scroll >= 380, `scrollTop=${scroll}`);

  await clickTab(page, 'Ayarlar');
  const state = await page.evaluate(() => {
    const body = document.querySelector('.park-menu__body');
    const tabs = document.querySelector('.park-menu__tabs');
    const firstRow = document.querySelector('.park-setting');
    const panel = document.querySelector('.park-menu__panel');
    const bodyRect = body.getBoundingClientRect();
    const tabsRect = tabs.getBoundingClientRect();
    const rowRect = firstRow ? firstRow.getBoundingClientRect() : null;
    return {
      scrollTop: body.scrollTop,
      tabsTop: tabsRect.top,
      panelTop: panel.getBoundingClientRect().top,
      bodyTop: bodyRect.top,
      tabsPosition: getComputedStyle(tabs).position,
      firstRowTop: rowRect && rowRect.top,
      firstRowBottom: rowRect && rowRect.bottom,
      bodyBottom: bodyRect.bottom,
    };
  });
  record('t2 scroll reset on tab switch', state.scrollTop === 0, `scrollTop=${state.scrollTop}`);
  record(
    't2 tabs sticky',
    state.tabsPosition === 'sticky' && Math.abs(state.tabsTop - (state.panelTop + 60)) < 70,
    `position=${state.tabsPosition} tabsTop=${state.tabsTop.toFixed(1)} panelTop=${state.panelTop.toFixed(1)}`,
  );
  record(
    't2 first settings row visible',
    state.firstRowTop >= state.bodyTop - 1 && state.firstRowBottom <= state.bodyBottom + 1,
    `row ${state.firstRowTop?.toFixed(1)}..${state.firstRowBottom?.toFixed(1)} body ${state.bodyTop.toFixed(1)}..${state.bodyBottom.toFixed(1)}`,
  );
  if (SHOTS) await page.screenshot({ path: path.join(OUT, 'menu_task2_settings_780x360.png') });
  record('t2 no page errors', errors.length === 0, errors[0] || 'none');
  await page.close();
}

async function checkGarage(browser) {
  // Task 3 acceptance at 780x360: without scrolling I must see the car, the
  // colours and a tappable SEÇ. Settings reset must be reachable too.
  const { page, errors } = await boot(browser, 780, 360);
  await clickTab(page, 'Garaj');
  await sleep(1600);
  const state = await page.evaluate(() => {
    const body = document.querySelector('.park-menu__body');
    const bodyRect = body.getBoundingClientRect();
    const stage = document.querySelector('.garage__stage');
    const swatch = document.querySelector('.garage__swatch');
    const select = document.querySelector('.garage__select');
    const name = document.querySelector('.garage__name');
    const visible = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        top: +r.top.toFixed(1),
        bottom: +r.bottom.toFixed(1),
        left: +r.left.toFixed(1),
        right: +r.right.toFixed(1),
        inView: r.top >= bodyRect.top - 1 && r.bottom <= bodyRect.bottom + 1,
        h: +r.height.toFixed(1),
        w: +r.width.toFixed(1),
      };
    };
    return {
      stage: visible(stage),
      swatch: visible(swatch),
      select: visible(select),
      name: visible(name),
      body: { top: +bodyRect.top.toFixed(1), bottom: +bodyRect.bottom.toFixed(1) },
      bodyScroll: body.scrollTop,
      canScroll: body.scrollHeight > body.clientHeight,
      selectLabel: select && select.textContent,
    };
  });
  record(
    't3 garage stage visible without scroll',
    !!state.stage && state.stage.inView && state.stage.h >= 90,
    `stage=${JSON.stringify(state.stage)}`,
  );
  record(
    't3 colour swatch visible without scroll',
    !!state.swatch && state.swatch.inView,
    `swatch=${JSON.stringify(state.swatch)}`,
  );
  record(
    't3 SEÇ visible without scroll + >=44px',
    !!state.select && state.select.inView && state.select.h >= 44,
    `select=${JSON.stringify(state.select)} label=${state.selectLabel}`,
  );
  record('t3 vehicle name visible', !!state.name && state.name.inView, `name=${JSON.stringify(state.name)}`);
  record('t3 body not scrolled', state.bodyScroll === 0, `scrollTop=${state.bodyScroll} canScroll=${state.canScroll}`);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, 'menu_task3_garage_780x360.png') });

  await clickTab(page, 'Ayarlar');
  const reset = await page.evaluate(() => {
    const body = document.querySelector('.park-menu__body');
    const btn = document.querySelector('.park-reset');
    const r = btn && btn.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    return r ? { top: r.top, bottom: r.bottom, bodyTop: b.top, bodyBottom: b.bottom, inView: r.top >= b.top - 1 && r.bottom <= b.bottom + 1 } : null;
  });
  record('t3 settings reset reachable first screen', !!reset && reset.inView, `reset=${JSON.stringify(reset)}`);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, 'menu_task3_settings_780x360.png') });
  record('t3 no page errors', errors.length === 0, errors[0] || 'none');
  await page.close();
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
  if (CHECK === 'scroll' || CHECK === 'all') await checkScroll(browser);
  if (CHECK === 'garage' || CHECK === 'all') await checkGarage(browser);
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nMENU ${CHECK} ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

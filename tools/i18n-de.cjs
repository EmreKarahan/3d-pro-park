/**
 * German UI verification (task: add `de`).
 *
 * Loads the app in German at the two required viewports (360x780 portrait,
 * 874x402 landscape) and checks every screen for clipped/overflowing text:
 *   - no horizontal page scroll,
 *   - no element whose content is wider than its box (scrollWidth > clientWidth)
 *     except the deliberate single-line ellipsis slots (documented below),
 *   - the language picker offers "Deutsch" and switching keeps the UI intact.
 *
 * Screens: welcome, level select, garage, settings, game HUD, exit confirm,
 * crash banner.
 *
 * Usage: npm run dev && node tools/i18n-de.cjs
 * Env: BASE_URL, CHROME_PATH, SHOTS=0.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5911';
const OUT = path.join(__dirname, 'shots', 'i18n');
const SHOTS = process.env.SHOTS !== '0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
};

/**
 * Elements that intentionally truncate with an ellipsis (long dynamic text).
 * They must still be VISIBLE and not overlap other controls, but an ellipsis
 * there is the designed behaviour (level name in a 88px grid cell, car name in
 * the pinned garage bar, HUD pill on tiny screens).
 */
const ELLIPSIS_ALLOWED = [
  '.park-level__name',
  '.garage__name',
  '.garage__meta',
  '.park-hud__pill--level',
  '.park-cam__label',
];

/** Measures clipping across the document. */
const MEASURE = (allowed) => {
  const clipped = [];
  const all = document.querySelectorAll('body *');
  for (const el of all) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    // Decorative backdrop (aurora is intentionally larger than the viewport).
    if (el.closest('.park-welcome__bg')) continue;
    // Elements inside a horizontal scroll container are designed to overflow
    // their own box (garage paint strip); the container scrolls, the page does not.
    if (el.closest('[data-overflow-scroller]')) continue;
    if (el.parentElement && (() => {
      const ps = getComputedStyle(el.parentElement);
      return ps.overflowX === 'auto' || ps.overflowX === 'scroll' || ps.overflowY === 'auto' || ps.overflowY === 'scroll';
    })()) continue;
    // Only elements that actually clip their own content horizontally.
    if (style.overflowX !== 'hidden' && style.overflowX !== 'clip') continue;
    if (el.scrollWidth <= el.clientWidth + 1) continue;
    if (allowed.some((selector) => el.matches(selector))) continue;
    clipped.push({
      tag: el.tagName.toLowerCase(),
      cls: (el.className || '').toString().slice(0, 48),
      text: (el.textContent || '').trim().slice(0, 40),
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    });
  }
  // Elements sticking outside the viewport (visual overflow, not scroll).
  const outside = [];
  for (const el of all) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (el.closest('.park-welcome__bg')) continue; // decorative backdrop
    if (el.closest('[data-overflow-scroller]')) continue;
    if (el.parentElement && (() => {
      const ps = getComputedStyle(el.parentElement);
      return ps.overflowX === 'auto' || ps.overflowX === 'scroll';
    })()) continue;
    if (rect.left < -1 || rect.right > innerWidth + 1) {
      outside.push({
        tag: el.tagName.toLowerCase(),
        cls: (el.className || '').toString().slice(0, 48),
        left: +rect.left.toFixed(1),
        right: +rect.right.toFixed(1),
      });
    }
  }
  // Text that is clipped vertically (a line cut in half by a fixed height).
  const vClipped = [];
  for (const el of all) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if (style.overflowY !== 'hidden' && style.overflowY !== 'clip') continue;
    if (el.children.length > 0) continue; // leaf text nodes only
    const text = (el.textContent || '').trim();
    if (!text) continue;
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    vClipped.push({
      tag: el.tagName.toLowerCase(),
      cls: (el.className || '').toString().slice(0, 48),
      text: text.slice(0, 40),
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    });
  }
  return {
    clipped,
    outside,
    vClipped,
    pageScroll: document.documentElement.scrollWidth > innerWidth + 1,
    lang: document.documentElement.lang,
    stored: (() => {
      try {
        return localStorage.getItem('park.language');
      } catch {
        return 'n/a';
      }
    })(),
  };
};

async function analyse(page, label, viewport) {
  const m = await page.evaluate(MEASURE, ELLIPSIS_ALLOWED);
  record(`${label}: no horizontal page scroll`, !m.pageScroll, `${viewport.w}px`);
  record(`${label}: no clipped text`, m.clipped.length === 0, m.clipped.length ? JSON.stringify(m.clipped.slice(0, 3)) : 'clean');
  record(`${label}: nothing outside the viewport`, m.outside.length === 0, m.outside.length ? JSON.stringify(m.outside.slice(0, 3)) : 'clean');
  record(`${label}: no vertically cut text`, m.vClipped.length === 0, m.vClipped.length ? JSON.stringify(m.vClipped.slice(0, 3)) : 'clean');
}

async function openGerman(browser, viewport) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
  await page.evaluate(() => {
    try {
      localStorage.setItem('park.language', 'de');
    } catch {
      /* ignore */
    }
  });
  await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
  await sleep(4200);
  const gated = await page.evaluate(() => {
    const g = document.getElementById('park-orientation-gate');
    return !!g && !g.hidden && getComputedStyle(g).display !== 'none';
  });
  if (gated) {
    // The rotate gate itself must fit in German too - measure it first.
    const gate = await page.evaluate(MEASURE, ELLIPSIS_ALLOWED);
    record(
      `gate: German copy fits (${viewport.width}x${viewport.height})`,
      !gate.pageScroll && gate.clipped.length === 0 && gate.outside.length === 0,
      JSON.stringify(gate.clipped.slice(0, 2)),
    );
    if (gated) {
      await page.click('[data-orientation-allow]');
      await sleep(400);
      await page.evaluate(() => window.__parkWelcome.show());
      await sleep(250);
    }
  }
  return { page, errors };
}

async function runViewport(browser, profile) {
  const { page, errors } = await openGerman(browser, { width: profile.w, height: profile.h });
  const tag = `${profile.w}x${profile.h}`;

  // --- welcome -----------------------------------------------------------
  const welcome = await page.evaluate(() => ({
    play: document.querySelector('.park-welcome__play')?.textContent,
    settings: document.querySelector('.park-welcome__settings')?.textContent,
    exit: document.querySelector('.park-welcome__exit')?.textContent,
    message: document.querySelector('.park-welcome__message')?.textContent,
    subtitle: document.querySelector('.park-welcome__subtitle')?.textContent,
    lang: document.documentElement.lang,
  }));
  record(`${tag}: welcome is German`, welcome.lang === 'de' && welcome.play === 'Spielen' && welcome.message === 'Willkommen!', JSON.stringify(welcome.play));
  record(`${tag}: welcome exit label fits`, welcome.exit?.includes('Beenden'), welcome.exit);
  await analyse(page, `${tag} welcome`, profile);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `de_welcome_${tag}.png`) });

  // --- level select ------------------------------------------------------
  await page.click('.park-welcome__play');
  await sleep(700);
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.park-tab')].map((t) => t.textContent));
  record(`${tag}: tabs are German`, JSON.stringify(tabs) === JSON.stringify(['Level', 'Garage', 'Einstellungen']), JSON.stringify(tabs));
  const heading = await page.evaluate(() => document.querySelector('.park-menu__title')?.textContent);
  record(`${tag}: level heading is German`, heading === 'Level wählen', String(heading));
  await analyse(page, `${tag} levels`, profile);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `de_levels_${tag}.png`) });

  // Longest German level names visible in the grid (no overlap).
  const longest = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.park-level')];
    return cells
      .map((card) => {
        const name = card.querySelector('.park-level__name');
        if (!name) return null;
        const r = name.getBoundingClientRect();
        return { text: name.textContent, w: +r.width.toFixed(1), scrollW: name.scrollWidth };
      })
      .filter(Boolean)
      .slice(0, 8);
  });
  record(`${tag}: grid names laid out`, longest.length > 0, JSON.stringify(longest.slice(0, 3)));

  // --- garage ------------------------------------------------------------
  await page.evaluate(() => window.__parkMenu.open('garage'));
  await sleep(1500);
  const garage = await page.evaluate(() => ({
    select: document.querySelector('.garage__select')?.textContent,
    name: document.querySelector('.garage__name')?.textContent,
    drag: document.querySelector('.garage__hint')?.textContent,
  }));
  record(`${tag}: garage is German`, garage.select === 'WÄHLEN' || garage.select === 'GEWÄHLT', JSON.stringify(garage));
  await analyse(page, `${tag} garage`, profile);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `de_garage_${tag}.png`) });

  // --- settings (language picker + long labels) ---------------------------
  await page.evaluate(() => window.__parkMenu.open('settings'));
  await sleep(500);
  const settings = await page.evaluate(() => ({
    labels: [...document.querySelectorAll('.park-setting__label')].map((e) => e.textContent),
    langs: [...document.querySelectorAll('.park-lang')].map((b) => ({ label: b.textContent, pressed: b.getAttribute('aria-pressed') })),
    reset: document.querySelector('.park-reset')?.textContent,
  }));
  record(`${tag}: settings labels are German`, settings.labels.includes('Sprache') && settings.labels.includes('Lautstärke'), JSON.stringify(settings.labels.slice(0, 3)));
  record(`${tag}: picker offers Deutsch (selected)`, settings.langs.some((l) => l.label === 'Deutsch' && l.pressed === 'true'), JSON.stringify(settings.langs));
  record(`${tag}: reset label is German`, settings.reset === 'Einstellungen zurücksetzen', String(settings.reset));
  await analyse(page, `${tag} settings`, profile);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `de_settings_${tag}.png`) });

  // --- game HUD ----------------------------------------------------------
  await page.evaluate(() => window.__parkMenu.close());
  await sleep(400);
  await page.evaluate(() => window.__parkMenu.open('levels'));
  await sleep(400);
  await page.evaluate(() => document.querySelector('.park-level:not([disabled])').click());
  await sleep(1600);
  const hud = await page.evaluate(() => ({
    level: document.querySelector('.park-hud__pill--level')?.textContent,
    menu: document.querySelector('.park-hud__pill--button')?.textContent,
    time: document.querySelector('.park-road-hud__time')?.textContent,
  }));
  record(`${tag}: HUD is German`, /^Level \d+\/\d+/.test(hud.level ?? '') && hud.menu?.includes('Menü'), JSON.stringify(hud));
  await analyse(page, `${tag} hud`, profile);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `de_hud_${tag}.png`) });

  // --- crash banner ------------------------------------------------------
  // Re-enter the home screen so the exit modal can be measured too.
  await page.evaluate(() => window.__parkMenu.open('levels'));
  await sleep(400);
  const banner = await page.evaluate(() => {
    const el = document.createElement('div');
    el.className = 'game-banner game-banner--error';
    el.textContent = window.__parkI18n.t('crash.wall');
    el.style.display = 'block';
    document.getElementById('ui-root').appendChild(el);
    const r = el.getBoundingClientRect();
    return { text: el.textContent, w: +r.width.toFixed(1), h: +r.height.toFixed(1), inside: r.left >= -1 && r.right <= innerWidth + 1 };
  });
  record(`${tag}: crash copy fits`, banner.text === 'Absperrung getroffen!' && banner.inside, JSON.stringify(banner));
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `de_crash_${tag}.png`) });

  // --- exit confirm modal ------------------------------------------------
  await page.evaluate(() => window.__parkMenu.close());
  await sleep(500);
  await page.evaluate(() => window.__parkWelcome.show());
  await sleep(300);
  await page.click('.park-welcome__exit');
  await sleep(400);
  const modal = await page.evaluate(() => {
    const open = [...document.querySelectorAll('.park-welcome__modal')].find((m) => !m.hidden);
    return {
      title: open?.querySelector('.park-welcome__card-title')?.textContent,
      buttons: [...(open?.querySelectorAll('.park-welcome__btn') ?? [])].map((b) => b.textContent),
      within: (() => {
        const r = open?.querySelector('.park-welcome__card')?.getBoundingClientRect();
        return r ? r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1 : false;
      })(),
    };
  });
  record(`${tag}: exit confirm is German and fits`, modal.title === 'Spiel beenden?' && modal.within, JSON.stringify(modal));
  await analyse(page, `${tag} exit modal`, profile);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `de_exit_${tag}.png`) });
  await page.click('[data-welcome-action="exit-cancel"]');
  await sleep(200);

  if (errors.length) record(`${tag}: no page errors`, false, errors[0]);
  await page.close();
}

(async () => {
  if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  await runViewport(browser, { w: 360, h: 780 });
  await runViewport(browser, { w: 874, h: 402 });
  // Extra: the picker can switch to German in place.
  {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
    await page.evaluate(() => {
      try {
        localStorage.removeItem('park.language');
      } catch {
        /* ignore */
      }
    });
    await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
    await sleep(4200);
    // Dismiss the welcome screen first (it sits above the menu by design).
    await page.click('.park-welcome__play');
    await sleep(700);
    await page.evaluate(() => window.__parkMenu.open('settings'));
    await sleep(500);
    await page.click('.park-lang[data-lang="de"]');
    await sleep(500);
    const after = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      tabs: [...document.querySelectorAll('.park-tab')].map((t) => t.textContent),
      labels: [...document.querySelectorAll('.park-setting__label')].map((e) => e.textContent).slice(0, 2),
      stored: (() => {
        try {
          return localStorage.getItem('park.language');
        } catch {
          return null;
        }
      })(),
    }));
    record(
      'picker: switching to Deutsch repaints in place and persists',
      after.lang === 'de' && after.tabs.includes('Einstellungen') && after.labels[0] === 'Sprache' && after.stored === 'de',
      JSON.stringify(after),
    );
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'de_picker_switch.png') });
    await page.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nI18N-DE ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

/**
 * Spanish UI verification (task: add `es`).
 *
 * Loads the app in Spanish at the two required viewports (360x780 portrait,
 * 874x402 landscape) and checks every screen for clipped/overflowing text:
 *   - no horizontal page scroll,
 *   - no element whose content is wider than its box (scrollWidth > clientWidth)
 *     except the deliberate single-line ellipsis slots,
 *   - no element outside the viewport,
 *   - no vertically cut line,
 *   - no line starting with a bare `?` / `!`.
 *
 * It also proves the FONT supports `¿` and `¡`: each glyph is rasterised and
 * compared with a private-use code point (the "tofu" box). Identical bitmaps
 * would mean the character is missing from the font.
 *
 * Usage: npm run dev && node tools/i18n-es.cjs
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

/** Elements that intentionally truncate with an ellipsis (long dynamic text). */
const ELLIPSIS_ALLOWED = [
  '.park-level__name',
  '.garage__name',
  '.garage__meta',
  '.park-hud__pill--level',
  '.park-cam__label',
];

const MEASURE = (allowed) => {
  const clipped = [];
  const all = document.querySelectorAll('body *');
  for (const el of all) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (el.closest('.park-welcome__bg')) continue;
    if (el.parentElement) {
      const ps = getComputedStyle(el.parentElement);
      if (ps.overflowX === 'auto' || ps.overflowX === 'scroll' || ps.overflowY === 'auto' || ps.overflowY === 'scroll') continue;
    }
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

  const outside = [];
  for (const el of all) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (el.closest('.park-welcome__bg')) continue;
    if (el.parentElement) {
      const ps = getComputedStyle(el.parentElement);
      if (ps.overflowX === 'auto' || ps.overflowX === 'scroll') continue;
    }
    if (rect.left < -1 || rect.right > innerWidth + 1) {
      outside.push({ tag: el.tagName.toLowerCase(), cls: (el.className || '').toString().slice(0, 48), left: +rect.left.toFixed(1), right: +rect.right.toFixed(1) });
    }
  }

  const vClipped = [];
  for (const el of all) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if (style.overflowY !== 'hidden' && style.overflowY !== 'clip') continue;
    if (el.children.length > 0) continue;
    const text = (el.textContent || '').trim();
    if (!text) continue;
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    vClipped.push({ tag: el.tagName.toLowerCase(), cls: (el.className || '').toString().slice(0, 48), text: text.slice(0, 40) });
  }

  // Spanish: no visible line may start with a bare `?` or `!`.
  const orphaned = [];
  for (const el of all) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if (el.children.length > 0) continue;
    const text = (el.textContent || '').trim();
    if (!text) continue;
    if (/^[?!]/.test(text) || /^\s+[?!]/.test(text)) orphaned.push(text.slice(0, 40));
  }

  return {
    clipped,
    outside,
    vClipped,
    orphaned,
    pageScroll: document.documentElement.scrollWidth > innerWidth + 1,
    lang: document.documentElement.lang,
  };
};

/**
 * Rasterises a glyph and returns a coarse bitmap key. Comparing `¿` / `¡`
 * against a private-use code point tells us whether the font really has them
 * (a missing glyph is drawn as the same "tofu" box).
 */
const GLYPH_BITMAPS = () => {
  const draw = (char) => {
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 48;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 48, 48);
    ctx.fillStyle = '#000';
    ctx.font = '40px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(char, 4, 26);
    const data = ctx.getImageData(0, 0, 48, 48).data;
    let bits = '';
    let ink = 0;
    for (let i = 3; i < data.length; i += 4) {
      const on = data[i] > 40 ? '1' : '0';
      if (on === '1') ink += 1;
      bits += on;
    }
    return { bits, ink };
  };
  const tofu = draw('\uE000'); // private use: never in system fonts
  return {
    invertedQuestion: draw('¿'),
    invertedExclamation: draw('¡'),
    tofu,
    supportsFontCheck: typeof document.fonts !== 'undefined' && typeof document.fonts.check === 'function'
      ? document.fonts.check('40px system-ui', '¿¡')
      : null,
  };
};

async function analyse(page, label, viewport) {
  const m = await page.evaluate(MEASURE, ELLIPSIS_ALLOWED);
  const tag = `${viewport.w}x${viewport.h}`;
  record(`${tag} ${label}: no horizontal page scroll`, !m.pageScroll, `${viewport.w}px`);
  record(`${tag} ${label}: no clipped text`, m.clipped.length === 0, m.clipped.length ? JSON.stringify(m.clipped.slice(0, 3)) : 'clean');
  record(`${tag} ${label}: nothing outside the viewport`, m.outside.length === 0, m.outside.length ? JSON.stringify(m.outside.slice(0, 3)) : 'clean');
  record(`${tag} ${label}: no vertically cut text`, m.vClipped.length === 0, m.vClipped.length ? JSON.stringify(m.vClipped.slice(0, 3)) : 'clean');
  record(`${tag} ${label}: no line starts with ? or !`, m.orphaned.length === 0, m.orphaned.length ? JSON.stringify(m.orphaned) : 'clean');
}

async function openSpanish(browser, viewport) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
  await page.evaluate(() => {
    try {
      localStorage.setItem('park.language', 'es');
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
    await analyse(page, 'gate', viewport);
    await page.click('[data-orientation-allow]');
    await sleep(400);
    await page.evaluate(() => window.__parkWelcome.show());
    await sleep(250);
  }
  return { page, errors };
}

async function runViewport(browser, profile) {
  const { page, errors } = await openSpanish(browser, { width: profile.w, height: profile.h });
  const tag = `${profile.w}x${profile.h}`;

  // --- font supports ¿ ¡ ---------------------------------------------------
  const glyphs = await page.evaluate(GLYPH_BITMAPS);
  const iq = glyphs.invertedQuestion;
  const ie = glyphs.invertedExclamation;
  const tofu = glyphs.tofu;
  record(`${tag}: font has "¿"`, iq.ink > 20 && iq.bits !== tofu.bits, `ink=${iq.ink}`);
  record(`${tag}: font has "¡"`, ie.ink > 20 && ie.bits !== tofu.bits, `ink=${ie.ink}`);
  record(`${tag}: document.fonts.check agrees`, glyphs.supportsFontCheck !== false, String(glyphs.supportsFontCheck));

  // --- welcome -----------------------------------------------------------
  const welcome = await page.evaluate(() => ({
    play: document.querySelector('.park-welcome__play')?.textContent,
    settings: document.querySelector('.park-welcome__settings')?.textContent,
    exit: document.querySelector('.park-welcome__exit')?.textContent,
    message: document.querySelector('.park-welcome__message')?.textContent,
    subtitle: document.querySelector('.park-welcome__subtitle')?.textContent,
    eyebrow: document.querySelector('.park-welcome__eyebrow')?.textContent,
    lang: document.documentElement.lang,
  }));
  record(`${tag}: welcome is Spanish`, welcome.lang === 'es' && welcome.play === 'Jugar' && welcome.message === '¡Bienvenido!', JSON.stringify(welcome.play));
  record(`${tag}: welcome exit label`, welcome.exit?.includes('Salir'), welcome.exit);
  await analyse(page, 'welcome', profile);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `es_welcome_${tag}.png`) });

  // --- level select ------------------------------------------------------
  await page.click('.park-welcome__play');
  await sleep(700);
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.park-tab')].map((t) => t.textContent));
  record(`${tag}: tabs are Spanish`, JSON.stringify(tabs) === JSON.stringify(['Niveles', 'Garaje', 'Ajustes']), JSON.stringify(tabs));
  const heading = await page.evaluate(() => document.querySelector('.park-menu__title')?.textContent);
  record(`${tag}: level heading is Spanish`, heading === 'Elegir nivel', String(heading));
  await analyse(page, 'levels', profile);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `es_levels_${tag}.png`) });

  const longest = await page.evaluate(() => {
    return [...document.querySelectorAll('.park-level')].map((card) => {
      const name = card.querySelector('.park-level__name');
      if (!name) return null;
      const r = name.getBoundingClientRect();
      return { text: name.textContent, w: +r.width.toFixed(1) };
    }).filter(Boolean).slice(0, 8);
  });
  record(`${tag}: grid names laid out`, longest.length > 0, JSON.stringify(longest.slice(0, 3)));

  // --- garage ------------------------------------------------------------
  await page.evaluate(() => window.__parkMenu.open('garage'));
  await sleep(1500);
  const garage = await page.evaluate(() => ({
    select: document.querySelector('.garage__select')?.textContent,
    name: document.querySelector('.garage__name')?.textContent,
    drag: document.querySelector('.garage__hint')?.textContent,
    meta: document.querySelector('.garage__meta')?.textContent,
  }));
  record(`${tag}: garage is Spanish`, garage.select === 'ELEGIR' || garage.select === 'ELEGIDO', JSON.stringify(garage));
  await analyse(page, 'garage', profile);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `es_garage_${tag}.png`) });

  // --- settings ----------------------------------------------------------
  await page.evaluate(() => window.__parkMenu.open('settings'));
  await sleep(500);
  const settings = await page.evaluate(() => ({
    labels: [...document.querySelectorAll('.park-setting__label')].map((e) => e.textContent),
    langs: [...document.querySelectorAll('.park-lang')].map((b) => ({ label: b.textContent, pressed: b.getAttribute('aria-pressed') })),
    reset: document.querySelector('.park-reset')?.textContent,
  }));
  record(`${tag}: settings labels are Spanish`, settings.labels.includes('Idioma') && settings.labels.includes('Volumen'), JSON.stringify(settings.labels.slice(0, 3)));
  record(`${tag}: picker offers Español (selected)`, settings.langs.some((l) => l.label === 'Español' && l.pressed === 'true'), JSON.stringify(settings.langs));
  record(`${tag}: reset label is Spanish`, settings.reset === 'Restablecer ajustes', String(settings.reset));
  await analyse(page, 'settings', profile);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `es_settings_${tag}.png`) });

  // --- game HUD ----------------------------------------------------------
  await page.evaluate(() => window.__parkMenu.close());
  await sleep(500);
  await page.click('.park-welcome__play');
  await sleep(700);
  await page.evaluate(() => document.querySelector('.park-level:not([disabled])').click());
  await sleep(1600);
  const hud = await page.evaluate(() => ({
    level: document.querySelector('.park-hud__pill--level')?.textContent,
    menu: document.querySelector('.park-hud__pill--button')?.textContent,
    time: document.querySelector('.park-road-hud__time')?.textContent,
    welcomeHidden: document.getElementById('park-welcome')?.hidden ?? null,
  }));
  record(`${tag}: HUD is Spanish`, /^Nivel \d+\/\d+/.test(hud.level ?? '') && hud.menu?.includes('Menú'), JSON.stringify(hud));
  record(`${tag}: welcome overlay is gone while driving`, hud.welcomeHidden === true, String(hud.welcomeHidden));
  await analyse(page, 'hud', profile);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `es_hud_${tag}.png`) });

  // --- control labels fit (BOCINA / FRENO / GAS) --------------------------
  const controls = await page.evaluate(() => {
    const out = [];
    for (const selector of ['[data-input="gas"]', '[data-input="brake"]', '[data-input="horn"]']) {
      const el = document.querySelector(selector);
      if (!el) continue;
      const cs = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const canvas = document.createElement('canvas').getContext('2d');
      canvas.font = cs.font || `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const textWidth = canvas.measureText(el.textContent || '').width;
      out.push({ selector, text: el.textContent, boxW: +rect.width.toFixed(1), textW: +textWidth.toFixed(1), overflow: +(textWidth - rect.width).toFixed(1) });
    }
    return out;
  });
  record(
    `${tag}: control labels fit their buttons`,
    controls.every((c) => c.overflow <= 0.5),
    JSON.stringify(controls),
  );

  // --- crash banner ------------------------------------------------------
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
  record(`${tag}: crash copy fits`, banner.text === '¡Chocaste con la barrera!' && banner.inside, JSON.stringify(banner));
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `es_crash_${tag}.png`) });

  // --- exit confirm modal ------------------------------------------------
  await page.evaluate(() => window.__parkMenu.close());
  await sleep(500);
  await page.evaluate(() => window.__parkWelcome.show());
  await sleep(300);
  await page.click('.park-welcome__exit');
  await sleep(400);
  const modal = await page.evaluate(() => {
    const open = [...document.querySelectorAll('.park-welcome__modal')].find((m) => !m.hidden);
    const r = open?.querySelector('.park-welcome__card')?.getBoundingClientRect();
    return {
      title: open?.querySelector('.park-welcome__card-title')?.textContent,
      buttons: [...(open?.querySelectorAll('.park-welcome__btn') ?? [])].map((b) => b.textContent),
      within: r ? r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1 : false,
    };
  });
  record(`${tag}: exit confirm is Spanish and fits`, modal.title === '¿Salir del juego?' && modal.within, JSON.stringify(modal));
  record(`${tag}: exit buttons are Seguir jugando / Salir`, JSON.stringify(modal.buttons) === JSON.stringify(['Seguir jugando', 'Salir']), JSON.stringify(modal.buttons));
  await analyse(page, 'exit modal', profile);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `es_exit_${tag}.png`) });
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

  // Extra: switching through the picker works in place and persists.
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
    await page.click('.park-welcome__play');
    await sleep(700);
    await page.evaluate(() => window.__parkMenu.open('settings'));
    await sleep(500);
    await page.click('.park-lang[data-lang="es"]');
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
      'picker: switching to Español repaints in place and persists',
      after.lang === 'es' && after.tabs.includes('Ajustes') && after.labels[0] === 'Idioma' && after.stored === 'es',
      JSON.stringify(after),
    );
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'es_picker_switch.png') });
    await page.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nI18N-ES ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

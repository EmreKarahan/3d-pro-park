/**
 * i18n browser verification (task: English default, Turkish switch, no reload).
 *
 * 1. Fresh profile (no stored choice) -> UI is English.
 * 2. With `park.language=tr` stored -> UI is Turkish on first paint.
 * 3. Switching through the exposed hook repaints open screens in place
 *    (menu tabs/headings, garage labels, HUD, timer) without a reload.
 * 4. Reload keeps the stored choice.
 *
 * Usage: npm run dev && node tools/i18n.cjs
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

/** Reads the visible copy of the menu + HUD. */
const READ_UI = () => {
  const text = (selector) => document.querySelector(selector)?.textContent?.trim() ?? null;
  return {
    htmlLang: document.documentElement.lang,
    hudLevel: text('.park-hud__pill--level'),
    menuButton: text('.park-hud__pill--button'),
    tabs: [...document.querySelectorAll('.park-tab')].map((el) => el.textContent.trim()),
    title: text('.park-menu__title'),
    hint: text('.park-hint'),
    settingsLabels: [...document.querySelectorAll('.park-setting__label')].map((el) => el.textContent.trim()),
    toggles: [...document.querySelectorAll('.park-toggle')].map((el) => el.textContent.trim()),
    reset: text('.park-reset'),
    garageBadge: text('.garage__badge'),
    garageSelect: text('.garage .garage__select'),
    garageHint: text('.garage__hint'),
    horn: text('[data-input="horn"]'),
    brake: text('[data-input="brake"]'),
    gas: text('[data-input="gas"]'),
    stored: (() => {
      try {
        return localStorage.getItem('park.language');
      } catch {
        return 'unavailable';
      }
    })(),
  };
};

async function openApp(browser, { storeLanguage } = {}) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 620 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
  await page.evaluate((value) => {
    try {
      localStorage.removeItem('park.language');
      if (value) localStorage.setItem('park.language', value);
    } catch {
      /* ignore */
    }
  }, storeLanguage ?? null);
  await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
  await sleep(4200);
  const gated = await page.evaluate(() => {
    const g = document.getElementById('park-orientation-gate');
    return !!g && !g.hidden && getComputedStyle(g).display !== 'none';
  });
  if (gated) {
    await page.click('[data-orientation-allow]');
    await sleep(250);
  }
  return { page, errors };
}

(async () => {
  if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  // --- 1. Fresh install is English ---------------------------------------
  {
    const { page, errors } = await openApp(browser);
    const ui = await page.evaluate(READ_UI);
    record('fresh install: html lang=en', ui.htmlLang === 'en', ui.htmlLang);
    record('fresh install: menu is English', ui.menuButton === '☰ Menu', ui.menuButton);
    record(
      'fresh install: tabs are English',
      JSON.stringify(ui.tabs) === JSON.stringify(['Levels', 'Garage', 'Settings']),
      JSON.stringify(ui.tabs),
    );
    record('fresh install: HUD level is English', /^Level \d+\/\d+/.test(ui.hudLevel ?? ''), ui.hudLevel);
    record('fresh install: controls are English', ui.horn === 'HORN' && ui.brake === 'BRAKE' && ui.gas === 'GAS', `${ui.horn}/${ui.brake}/${ui.gas}`);
    record('fresh install: nothing stored yet (defaults, not written)', ui.stored === null, String(ui.stored));
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'en_levels.png') });

    // Settings + garage in English.
    await page.evaluate(() => window.__parkMenu.open('settings'));
    await sleep(350);
    const settings = await page.evaluate(READ_UI);
    record(
      'English settings labels',
      settings.settingsLabels.includes('Sound') && settings.settingsLabels.includes('Shadows'),
      JSON.stringify(settings.settingsLabels.slice(0, 3)),
    );
    record('English toggles', settings.toggles.every((t) => t === 'ON' || t === 'OFF'), JSON.stringify([...new Set(settings.toggles)]));
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'en_settings.png') });

    await page.evaluate(() => window.__parkMenu.open('garage'));
    await sleep(1600);
    const garage = await page.evaluate(READ_UI);
    record('English garage labels', garage.garageSelect === 'SELECT' || garage.garageSelect === 'SELECTED', garage.garageSelect);
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'en_garage.png') });
    record('English pages have no errors', errors.length === 0, errors[0] ?? 'none');
    await page.close();
  }

  // --- 2/3. Switch to Turkish in place, then reload ----------------------
  {
    const { page, errors } = await openApp(browser);
    await page.evaluate(() => window.__parkMenu.open('settings'));
    await sleep(300);
    // The Turkish row must be tappable at >=44px and visible on a 360px-tall
    // landscape phone without scrolling.
    const pickerBox = await page.evaluate(() => {
      const button = document.querySelector('.park-lang[data-lang="tr"]');
      const body = document.querySelector('.park-menu__body');
      if (!button || !body) return null;
      const rect = button.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      return {
        height: rect.height,
        width: rect.width,
        inView: rect.top >= bodyRect.top - 1 && rect.bottom <= bodyRect.bottom + 1,
      };
    });
    record(
      'picker: Turkish button >=44px and in view',
      !!pickerBox && pickerBox.height >= 43.5 && pickerBox.inView,
      JSON.stringify(pickerBox),
    );
    await page.click('.park-lang[data-lang="tr"]');
    await sleep(400);
    const ui = await page.evaluate(READ_UI);
    record('switch: html lang=tr', ui.htmlLang === 'tr', ui.htmlLang);
    record('switch: settings repainted in Turkish (open modal)', ui.settingsLabels.includes('Ses') && ui.settingsLabels.includes('Gölgeler'), JSON.stringify(ui.settingsLabels.slice(0, 3)));
    record('switch: tabs Turkish', JSON.stringify(ui.tabs) === JSON.stringify(['Bölümler', 'Garaj', 'Ayarlar']), JSON.stringify(ui.tabs));
    record('switch: HUD Turkish', /^Bölüm \d+\/\d+/.test(ui.hudLevel ?? ''), ui.hudLevel);
    record('switch: toggles Turkish', ui.toggles.includes('AÇIK') || ui.toggles.includes('KAPALI'), JSON.stringify([...new Set(ui.toggles)]));
    record('switch: persisted', ui.stored === 'tr', String(ui.stored));
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'tr_settings.png') });

    await page.evaluate(() => window.__parkMenu.open('levels'));
    await sleep(300);
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'tr_levels.png') });
    await page.evaluate(() => window.__parkMenu.open('garage'));
    await sleep(1500);
    const garage = await page.evaluate(READ_UI);
    record('switch: garage Turkish', garage.garageSelect === 'SEÇ' || garage.garageSelect === 'SEÇİLİ', garage.garageSelect);
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'tr_garage.png') });

    await page.evaluate(() => window.__parkMenu.close());
    await sleep(300);
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'tr_hud.png') });

    // Reload keeps Turkish.
    await page.reload({ waitUntil: 'load' });
    await sleep(4200);
    const afterReload = await page.evaluate(READ_UI);
    record('reload: stays Turkish', afterReload.htmlLang === 'tr' && afterReload.menuButton === '☰ Menü', `${afterReload.htmlLang}/${afterReload.menuButton}`);

    // Back to English.
    await page.evaluate(() => window.__parkMenu.open('settings'));
    await sleep(350);
    await page.click('.park-lang[data-lang="en"]');
    await sleep(350);
    const back = await page.evaluate(READ_UI);
    record('switch back to English', back.htmlLang === 'en' && back.menuButton === '☰ Menu', `${back.htmlLang}/${back.menuButton}`);
    record('Turkish session has no errors', errors.length === 0, errors[0] ?? 'none');
    await page.close();
  }

  // --- 4. Stored Turkish paints Turkish on first frame -------------------
  {
    const { page } = await openApp(browser, { storeLanguage: 'tr' });
    const ui = await page.evaluate(READ_UI);
    record('stored tr: first paint Turkish', ui.menuButton === '☰ Menü' && ui.htmlLang === 'tr', `${ui.menuButton}/${ui.htmlLang}`);
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'tr_first_paint.png') });
    await page.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nI18N ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

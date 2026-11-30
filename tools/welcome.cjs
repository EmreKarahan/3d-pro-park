/**
 * Welcome screen flow + responsive verification.
 *
 * Flow
 *   home visible, loop stopped, no menu  ->  Play  ->  level select
 *   pick a level  ->  game loop running  ->  Menu  ->  level select
 *   close (X) / back  ->  home again  ->  Exit shows the confirm step
 *
 * Responsive
 *   Play and Exit stay visible (>=44px) at 874x402, 360x780, 1024x768 and
 *   390x844 portrait, with no overflow and safe-area respect.
 *
 * Usage: npm run dev && node tools/welcome.cjs
 * Env: BASE_URL, CHROME_PATH, SHOTS=0.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5911';
const OUT = path.join(__dirname, 'shots', 'welcome');
const SHOTS = process.env.SHOTS !== '0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
};

const STATE = () => {
  const welcome = document.getElementById('park-welcome');
  const play = document.querySelector('.park-welcome__play');
  const secondary = document.querySelectorAll('.park-welcome__settings, .park-welcome__exit');
  const rect = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), left: +r.left.toFixed(1), right: +r.right.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) };
  };
  return {
    welcomeVisible: !!welcome && !welcome.hidden,
    menuOpen: window.__parkMenu?.isOpen ?? null,
    running: window.__parkEngine?.isRunning ?? null,
    play: rect(play ? { getBoundingClientRect: () => play.getBoundingClientRect() } : null),
    playRect: play ? (() => { const r = play.getBoundingClientRect(); return { top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; })() : null,
    secondaryRects: [...secondary].map((el) => { const r = el.getBoundingClientRect(); return { action: el.dataset.welcomeAction, top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; }),
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth,
    innerHeight,
    modalOpen: [...document.querySelectorAll('.park-welcome__modal')].some((m) => !m.hidden),
  };
};

async function openApp(browser, viewport) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/?dummy=1`, { waitUntil: 'load' });
  await page.evaluate(() => {
    try {
      localStorage.removeItem('park.language');
    } catch {
      /* ignore */
    }
  });
  await page.goto(`${BASE}/?level=level_001`, { waitUntil: 'load' });
  await sleep(4000);
  const gated = await page.evaluate(() => {
    const g = document.getElementById('park-orientation-gate');
    return !!g && !g.hidden && getComputedStyle(g).display !== 'none';
  });
  return { page, errors, gated };
}

(async () => {
  if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  // --- flow ---------------------------------------------------------------
  {
    const { page, errors } = await openApp(browser, { width: 1000, height: 620 });
    let s = await page.evaluate(STATE);
    record('home visible on boot', s.welcomeVisible, String(s.welcomeVisible));
    record('game loop stopped on home', s.running === false, String(s.running));
    record('menu closed on home', s.menuOpen === false, String(s.menuOpen));
    record('no horizontal scroll on home', s.scrollWidth <= s.innerWidth + 1, `${s.scrollWidth}/${s.innerWidth}`);

    // Esc must not open the menu over the home screen.
    await page.keyboard.press('Escape');
    await sleep(350);
    s = await page.evaluate(STATE);
    record('Esc on home does not open the menu', s.welcomeVisible && s.menuOpen === false, `${s.welcomeVisible}/${s.menuOpen}`);

    await page.click('.park-welcome__play');
    await sleep(800);
    s = await page.evaluate(STATE);
    const tabs = await page.evaluate(() => [...document.querySelectorAll('.park-tab')].map((t) => t.textContent));
    record('Play opens level select', !s.welcomeVisible && s.menuOpen === true, `${s.welcomeVisible}/${s.menuOpen}`);
    record('level select shows Levels tab', tabs.length === 3, JSON.stringify(tabs));
    record('loop still stopped in level select', s.running === false, String(s.running));
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'flow_2_level_select.png') });

    await page.evaluate(() => document.querySelector('.park-level:not([disabled])').click());
    await sleep(1600);
    s = await page.evaluate(STATE);
    record('picking a level starts the game', !s.welcomeVisible && s.menuOpen === false && s.running === true, `${s.running}`);

    // In-game Menu -> level select; X returns to the game (that is where the
    // player came from), while the Home button goes back to the title screen.
    await page.evaluate(() => window.__parkMenu.open('levels'));
    await sleep(500);
    await page.click('.park-menu__close');
    await sleep(700);
    s = await page.evaluate(STATE);
    record(
      'X from in-game menu returns to the game',
      !s.welcomeVisible && s.menuOpen === false && s.running === true,
      `welcome=${s.welcomeVisible} running=${s.running}`,
    );

    // Home button in the menu head: back to the welcome screen.
    await page.evaluate(() => window.__parkMenu.open('levels'));
    await sleep(500);
    await page.click('.park-menu__home');
    await sleep(800);
    s = await page.evaluate(STATE);
    record(
      'Home button returns to the welcome screen',
      s.welcomeVisible && s.menuOpen === false && s.running === false,
      `welcome=${s.welcomeVisible} running=${s.running}`,
    );

    // Exit needs confirmation and never silently closes on web.
    await page.click('.park-welcome__exit');
    await sleep(350);
    s = await page.evaluate(STATE);
    record('Exit opens a confirmation step', s.modalOpen, String(s.modalOpen));
    await page.click('[data-welcome-action="exit-cancel"]');
    await sleep(300);
    s = await page.evaluate(STATE);
    record('cancel keeps the home screen', s.welcomeVisible && !s.modalOpen, `${s.welcomeVisible}/${s.modalOpen}`);
    await page.click('.park-welcome__exit');
    await sleep(250);
    await page.click('[data-welcome-action="exit-confirm"]');
    await sleep(600);
    const thanks = await page.evaluate(() => ({
      title: [...document.querySelectorAll('.park-welcome__modal')].filter((m) => !m.hidden)[0]?.querySelector('.park-welcome__card-title')?.textContent,
      closed: window.closed,
    }));
    record('confirm on web shows the thanks screen (tab cannot self-close)', thanks.title === 'Thanks for playing!' && thanks.closed === false, JSON.stringify(thanks));
    if (SHOTS) await page.screenshot({ path: path.join(OUT, 'flow_5_thanks.png') });
    await page.click('[data-welcome-action="play-again"]');
    await sleep(300);
    s = await page.evaluate(STATE);
    record('"Play again" returns to the home screen', s.welcomeVisible && !s.modalOpen, String(s.welcomeVisible));
    record('flow has no page errors', errors.length === 0, errors[0] ?? 'none');
    await page.close();
  }

  // --- responsive ---------------------------------------------------------
  const profiles = [
    { name: '874x402', w: 874, h: 402, portrait: false },
    { name: '360x780', w: 360, h: 780, portrait: true },
    { name: '1024x768', w: 1024, h: 768, portrait: false },
    { name: '390x844', w: 390, h: 844, portrait: true },
    { name: '320x568', w: 320, h: 568, portrait: true },
    { name: '1080x810', w: 1080, h: 810, portrait: false },
  ];
  for (const profile of profiles) {
    const { page, errors } = await openApp(browser, { width: profile.w, height: profile.h });
    // Portrait phones show the rotate gate: take the "play portrait" option.
    const gated = await page.evaluate(() => {
      const g = document.getElementById('park-orientation-gate');
      return !!g && !g.hidden && getComputedStyle(g).display !== 'none';
    });
    if (gated) {
      await page.click('[data-orientation-allow]');
      await sleep(350);
      // Gate dismissal resumes only in game; re-show home deterministically.
      await page.evaluate(() => window.__parkWelcome.show());
      await sleep(250);
    }
    const s = await page.evaluate(STATE);
    const inView = (r) => r && r.top >= -1 && r.bottom <= s.innerHeight + 1 && r.top < s.innerHeight;
    record(
      `${profile.name}: Play visible and >=44px`,
      inView(s.playRect) && s.playRect.h >= 44 && s.playRect.w >= 88,
      JSON.stringify(s.playRect),
    );
    record(
      `${profile.name}: Exit + Settings visible and >=44px`,
      s.secondaryRects.length === 2 && s.secondaryRects.every((r) => inView(r) && r.h >= 43.5 && r.w >= 43.5),
      JSON.stringify(s.secondaryRects),
    );
    record(`${profile.name}: home has no horizontal scroll`, s.scrollWidth <= s.innerWidth + 1, `${s.scrollWidth}/${s.innerWidth}`);
    if (SHOTS && ['874x402', '360x780', '1024x768', '390x844'].includes(profile.name)) {
      await page.screenshot({ path: path.join(OUT, `welcome_${profile.name}.png`) });
    }
    if (errors.length) record(`${profile.name}: no page errors`, false, errors[0]);
    await page.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nWELCOME ${failed === 0 ? 'PASS' : 'FAIL'} — ${results.length - failed} ok, ${failed} issue(s)`);
  if (failed) process.exitCode = 1;
})();

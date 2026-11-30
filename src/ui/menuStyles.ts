/**
 * Styles for the game shell: HUD, main menu, level select, garage, settings.
 * Injected once by `GameMenu`, kept out of `index.html` so the markup stays
 * minimal and the menu owns its own presentation.
 */

export const MENU_STYLE_ID = 'park-menu-styles';

export const MENU_STYLES = `
.park-hud {
  position: absolute;
  top: calc(var(--sai-top) + clamp(6px, 1.6vmin, 10px));
  left: calc(var(--sai-left) + clamp(6px, 1.6vmin, 10px));
  right: calc(var(--sai-right) + clamp(6px, 1.6vmin, 10px));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: clamp(6px, 1.6vmin, 10px);
  pointer-events: none;
  z-index: 55;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
}
.park-hud__group {
  display: flex;
  align-items: center;
  gap: clamp(6px, 1.6vmin, 8px);
  min-width: 0;
  flex: 0 1 auto;
}
.park-hud__pill {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: clamp(6px, 1.6vmin, 7px) clamp(9px, 2.4vmin, 13px);
  border-radius: 999px;
  background: rgba(12, 15, 19, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.22);
  color: #eef3f9;
  font-size: clamp(12px, 2.6vmin, 13px);
  font-weight: 650;
  letter-spacing: 0.01em;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
.park-hud__pill--level { flex: 0 1 auto; }
.park-hud__pill--stars { flex: 0 0 auto; }
.park-hud__pill--button {
  cursor: pointer;
  border-color: rgba(255, 255, 255, 0.4);
  background: rgba(255, 107, 53, 0.9);
  color: #fff;
  /* 44px tap target on every device (task 5). */
  min-height: 44px;
  min-width: 44px;
  flex: 0 0 auto;
  justify-content: center;
  touch-action: manipulation;
}
.park-hud__pill--button:active { transform: scale(0.97); }
.park-hud__stars { color: #ffd166; letter-spacing: 0.06em; }

/* --- menu shell ---------------------------------------------------------- */
/* NOTE: #ui-root is pointer-events:none so the HUD never blocks the canvas.
   The modal must opt back in explicitly, otherwise every tap falls through to
   the 3D canvas (X / tabs / scroll all appear "broken"). */
.park-menu {
  position: absolute;
  inset: 0;
  z-index: 80;
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: calc(var(--sai-top) + 12px)
           calc(var(--sai-right) + 12px)
           calc(var(--sai-bottom) + 12px)
           calc(var(--sai-left) + 12px);
  background: rgba(6, 8, 11, 0.78);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  color: #e9eff7;
  overflow: hidden;
  overscroll-behavior: contain;
  touch-action: none;
}
.park-menu[hidden] { display: none; }

.park-menu__panel {
  width: min(940px, 100%);
  /* Definite height (not just a max) so the flex children can fill it: the
     garage tab needs the body to have a resolved height for the preview to
     take the remaining space (task 3). */
  height: min(940px, 100%);
  max-height: calc(100dvh - 24px);
  display: flex;
  flex-direction: column;
  border-radius: 20px;
  background: linear-gradient(180deg, #14181f, #0d1116);
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
  overflow: hidden;
  min-height: 0;
}

.park-menu__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
  flex: 0 0 auto;
}
.park-menu__title {
  margin: 0;
  font-size: 17px;
  font-weight: 800;
  letter-spacing: 0.02em;
}
.park-menu__head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
.park-menu__home {
  min-height: 44px;
  min-width: 44px;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.06);
  color: #cfdcea;
  font-size: clamp(12px, 2.4vmin, 13px);
  font-weight: 700;
  cursor: pointer;
  touch-action: manipulation;
  white-space: nowrap;
}
.park-menu__home:active { transform: scale(0.96); }
.park-menu__close {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.06);
  color: #e9eff7;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  touch-action: manipulation;
  flex: 0 0 auto;
}
.park-menu__close:active { transform: scale(0.95); }

.park-menu__tabs {
  display: flex;
  gap: 6px;
  padding: 10px 14px 0;
  flex-wrap: wrap;
  flex: 0 0 auto;
  /* Task 2: the tab bar stays pinned while the body scrolls (it is a direct
     flex child above the scrolling body, so this also holds when the panel
     is short). */
  position: sticky;
  top: 0;
  z-index: 3;
  background: linear-gradient(180deg, #14181f 72%, rgba(20, 24, 31, 0));
}
.park-tab {
  padding: 11px 16px;
  min-height: 44px;
  border-radius: 11px 11px 0 0;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-bottom: none;
  background: rgba(255, 255, 255, 0.03);
  color: #aab6c4;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  touch-action: manipulation;
}
.park-tab[aria-selected="true"] {
  background: rgba(255, 107, 53, 0.16);
  border-color: rgba(255, 107, 53, 0.55);
  color: #ffd9c6;
}

.park-menu__body {
  padding: 16px 18px 20px;
  overflow-y: auto;
  overflow-x: hidden;
  flex: 1 1 auto;
  min-height: 0;
  max-height: 100%;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  touch-action: pan-y;
}
.park-menu__body::-webkit-scrollbar { width: 10px; }
.park-menu__body::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.18);
  border-radius: 8px;
}

/* Garage tab (task 3): the body stops scrolling and the preview fills it, so
   the sticky action bar with SELECT is always on screen. */
.park-menu__body--fill {
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden;
  padding-bottom: 12px;
}
.park-menu__body--fill > .garage-host {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.park-menu__body--fill > .garage-host > .garage { flex: 1 1 0; min-height: 0; }
.park-menu__body--fill > .park-hint { display: none; }

/* Settings reset pinned to the bottom of the scroll area (task 3). */
.park-settings__bar {
  position: sticky;
  bottom: 0;
  z-index: 2;
  display: flex;
  padding: 8px 0 0;
  margin-top: 2px;
  background: linear-gradient(0deg, #0d1116 70%, rgba(13, 17, 22, 0));
}

/* --- level grid ---------------------------------------------------------- */
.park-levels {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
  gap: 10px;
}
.park-level {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 11px 6px 9px;
  min-height: 44px;
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.05);
  color: #e9eff7;
  cursor: pointer;
  font-family: inherit;
  touch-action: manipulation;
}
.park-level:disabled {
  opacity: 0.42;
  cursor: not-allowed;
  background: rgba(255, 255, 255, 0.02);
}
.park-level[data-current="true"] {
  border-color: #ff6b35;
  box-shadow: 0 0 0 2px rgba(255, 107, 53, 0.35) inset;
}
.park-level__num { font-size: 15px; font-weight: 800; }
.park-level__stars { font-size: 12px; letter-spacing: 0.12em; color: #ffd166; min-height: 14px; }
.park-level__stars--empty { color: rgba(255, 255, 255, 0.22); }
.park-level__lock { font-size: 12px; opacity: 0.7; }

/* Compact chrome on very short landscape screens (task 3): every pixel saved
   here goes straight to the garage preview. */
@media (max-height: 430px) {
  .park-menu { padding-top: calc(var(--sai-top) + 6px); padding-bottom: calc(var(--sai-bottom) + 6px); }
  .park-menu__panel { border-radius: 14px; max-height: calc(100dvh - 12px); }
  .park-menu__head { padding: 7px 14px; }
  .park-menu__title { font-size: 15px; }
  .park-menu__close { width: 44px; height: 44px; }
  .park-menu__tabs { padding: 6px 12px 0; gap: 5px; }
  .park-tab { padding: 7px 12px; min-height: 44px; }
  .park-menu__body { padding: 10px 14px 12px; max-height: none; }
  .park-menu__body--fill { gap: 6px; padding-bottom: 8px; }
  .garage { gap: 5px; }
  .garage__bar { padding: 5px 0 0; }
}

.park-setting--slider { align-items: center; }
.park-slider {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 150px;
}
.park-slider__input {
  flex: 1;
  width: 110px;
  accent-color: #ff7d47;
  touch-action: manipulation;
}
.park-slider__value {
  min-width: 42px;
  text-align: right;
  font-size: 12px;
  font-weight: 700;
  color: #cbd6e2;
}

/* Garage styles live in src/garage/garageStyles.ts. */

/* --- settings ------------------------------------------------------------ */
.park-settings { display: flex; flex-direction: column; gap: 10px; max-width: 520px; }
.park-setting {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 14px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(255, 255, 255, 0.09);
}
.park-setting__label { font-size: clamp(12px, 2.6vmin, 13px); font-weight: 650; }
.park-setting__hint { font-size: 12px; color: #93a3b4; margin-top: 2px; }

/* Language picker (segmented buttons, >=44px targets, wraps on narrow screens). */
.park-langs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: flex-end;
}
.park-lang {
  min-height: 44px;
  min-width: 44px;
  padding: 8px 14px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.08);
  color: #e9eff7;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  touch-action: manipulation;
  white-space: nowrap;
}
.park-lang[aria-pressed="true"] {
  background: rgba(255, 107, 53, 0.24);
  border-color: rgba(255, 107, 53, 0.75);
  color: #ffd9c6;
}
.park-lang:active { transform: scale(0.97); }
@media (max-width: 420px) {
  .park-setting--lang { flex-wrap: wrap; row-gap: 8px; }
  .park-langs { width: 100%; justify-content: flex-start; }
  .park-lang { flex: 1 1 auto; }
}
.park-toggle {
  min-width: 62px;
  min-height: 44px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.08);
  color: #e9eff7;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
  touch-action: manipulation;
}
.park-toggle[aria-pressed="true"] {
  background: rgba(46, 204, 113, 0.8);
  border-color: #2ecc71;
  color: #06210f;
}
.park-reset {
  margin-top: 6px;
  min-height: 44px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid rgba(255, 120, 120, 0.5);
  background: rgba(180, 24, 24, 0.28);
  color: #ffd7d7;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  align-self: flex-start;
  touch-action: manipulation;
}

.park-menu__foot {
  padding: 12px 18px 16px;
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
.park-cta {
  flex: 1 1 160px;
  min-height: 48px;
  padding: 13px 18px;
  border-radius: 13px;
  border: none;
  background: linear-gradient(180deg, #ff7d47, #e8551c);
  color: #fff;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.02em;
  cursor: pointer;
  touch-action: manipulation;
}
.park-cta:active { transform: scale(0.985); }
.park-cta--ghost {
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: #d7e2ee;
}
.park-hint {
  margin: 8px 0 0;
  font-size: 12px;
  color: #8b9aab;
  line-height: 1.5;
}

/* --- responsive breakpoints (task 5) -------------------------------------
   Sizing by the short side keeps the menu readable and unclipped from 320px
   phones up to tablets; the layout itself only needs a few structural
   switches. */
.park-tab {
  font-size: clamp(12px, 2.6vmin, 13px);
  padding: clamp(8px, 2vmin, 11px) clamp(9px, 2.6vmin, 16px);
}
.park-menu__title { font-size: clamp(14px, 3.6vmin, 17px); }
.park-level__name { font-size: 12px; }

/* Very small phones (< 360px wide): tighter gutters, wrapping setting rows. */
@media (max-width: 359px) {
  .park-menu { padding-left: calc(var(--sai-left) + 6px); padding-right: calc(var(--sai-right) + 6px); }
  .park-menu__body { padding: 10px; }
  .park-menu__head { padding: 10px 12px; }
  .park-setting { flex-wrap: wrap; row-gap: 8px; }
  .park-slider { width: 100%; min-width: 0; }
  .park-levels { grid-template-columns: repeat(auto-fill, minmax(80px, 1fr)); gap: 8px; }
}

/* Tablets / desktop: roomier cards, never more than a readable row. */
@media (min-width: 700px) {
  .park-levels { grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); }
}

/* Landscape phones: cap the body width so long lines stay readable. */
@media (orientation: landscape) and (max-height: 480px) {
  .park-settings { max-width: 100%; }
  .park-setting { padding: 9px 12px; }
}
`;

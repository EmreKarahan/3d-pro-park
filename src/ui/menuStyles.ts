/**
 * Styles for the game shell: HUD, main menu, level select, garage, settings.
 * Injected once by `GameMenu`, kept out of `index.html` so the markup stays
 * minimal and the menu owns its own presentation.
 */

export const MENU_STYLE_ID = 'park-menu-styles';

export const MENU_STYLES = `
.park-hud {
  position: absolute;
  top: calc(env(safe-area-inset-top, 0px) + 10px);
  left: calc(env(safe-area-inset-left, 0px) + 10px);
  right: calc(env(safe-area-inset-right, 0px) + 10px);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  pointer-events: none;
  z-index: 55;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
}
.park-hud__pill {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 13px;
  border-radius: 999px;
  background: rgba(12, 15, 19, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.22);
  color: #eef3f9;
  font-size: 13px;
  font-weight: 650;
  letter-spacing: 0.01em;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}
.park-hud__pill--button {
  cursor: pointer;
  border-color: rgba(255, 255, 255, 0.4);
  background: rgba(255, 107, 53, 0.9);
  color: #fff;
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
  padding: calc(env(safe-area-inset-top, 0px) + 12px)
           calc(env(safe-area-inset-right, 0px) + 12px)
           calc(env(safe-area-inset-bottom, 0px) + 12px)
           calc(env(safe-area-inset-left, 0px) + 12px);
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
  max-height: calc(100dvh - 140px);
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  touch-action: pan-y;
}
.park-menu__body::-webkit-scrollbar { width: 10px; }
.park-menu__body::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.18);
  border-radius: 8px;
}

/* --- level grid ---------------------------------------------------------- */
.park-levels {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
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
.park-level__stars { font-size: 11px; letter-spacing: 0.12em; color: #ffd166; min-height: 14px; }
.park-level__stars--empty { color: rgba(255, 255, 255, 0.22); }
.park-level__lock { font-size: 12px; opacity: 0.7; }

/* --- garage -------------------------------------------------------------- */
.park-cars {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 12px;
}
.park-car {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px 14px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.05);
  color: inherit;
  text-align: left;
  cursor: pointer;
  font-family: inherit;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
.park-car:focus-visible { outline: 2px solid #ff6b35; outline-offset: 2px; }
.park-car[aria-pressed="true"] {
  border-color: #2ecc71;
  box-shadow: 0 0 0 2px rgba(46, 204, 113, 0.3) inset;
}
.park-car__preview {
  height: 74px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: radial-gradient(ellipse at 50% 78%, rgba(90, 130, 170, 0.22), transparent 70%);
  border-radius: 10px;
  overflow: hidden;
}
.park-car__preview svg {
  width: 100%;
  max-width: 190px;
  height: auto;
  animation: park-car-spin 7s ease-in-out infinite alternate;
}
@keyframes park-car-spin {
  from { transform: translateX(-4px) scaleX(0.97); }
  to { transform: translateX(4px) scaleX(1); }
}
.park-car__name { font-size: 14px; font-weight: 800; }
.park-car__meta { font-size: 11px; color: #9fb0c2; line-height: 1.35; }
.park-car__swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}
.park-swatch {
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.3);
  cursor: pointer;
  touch-action: manipulation;
}
.park-swatch[aria-pressed="true"] {
  border-color: #fff;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.35);
  transform: scale(1.12);
}
.park-car__badge {
  position: absolute;
  top: 10px;
  right: 10px;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.08em;
  padding: 3px 8px;
  border-radius: 999px;
  background: rgba(46, 204, 113, 0.2);
  color: #7ff0b0;
  text-transform: uppercase;
}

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
.park-setting__label { font-size: 13px; font-weight: 650; }
.park-setting__hint { font-size: 11px; color: #93a3b4; margin-top: 2px; }
.park-toggle {
  min-width: 62px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.08);
  color: #e9eff7;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
}
.park-toggle[aria-pressed="true"] {
  background: rgba(46, 204, 113, 0.8);
  border-color: #2ecc71;
  color: #06210f;
}
.park-reset {
  margin-top: 6px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid rgba(255, 120, 120, 0.5);
  background: rgba(180, 24, 24, 0.28);
  color: #ffd7d7;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  align-self: flex-start;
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
  padding: 13px 18px;
  border-radius: 13px;
  border: none;
  background: linear-gradient(180deg, #ff7d47, #e8551c);
  color: #fff;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.02em;
  cursor: pointer;
}
.park-cta:active { transform: scale(0.985); }
.park-cta--ghost {
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: #d7e2ee;
}
.park-hint {
  margin: 8px 0 0;
  font-size: 11px;
  color: #8b9aab;
  line-height: 1.5;
}
`;

/**
 * Responsive HUD styles (task 5).
 *
 * The HUD, camera button and road timer used fixed pixel offsets; on a 320px
 * phone they overlapped each other and the notch. These rules replace the
 * inline styles with `clamp()`-based sizing driven by the short side of the
 * viewport, keep every tap target >= 44x44px, and respect the safe-area
 * variables (`--sai-*`).
 */

export const RESPONSIVE_STYLE_ID = 'park-responsive-styles';

export const RESPONSIVE_STYLES = `
/* --- camera mode button --------------------------------------------------- */
.park-cam {
  position: fixed;
  right: calc(var(--sai-right) + 12px);
  top: calc(var(--sai-top) + 56px);
  z-index: 70;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 44px;
  min-height: 44px;
  max-width: min(48vw, 220px);
  padding: 0 clamp(9px, 2vmin, 13px);
  border-radius: 11px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(12, 26, 40, 0.72);
  color: #fff;
  font: 600 clamp(12px, 2.5vmin, 13px) system-ui, sans-serif;
  cursor: pointer;
  touch-action: manipulation;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}
.park-cam:active { transform: scale(0.97); }
.park-cam__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* Narrow phones: icon-only button (44x44) so it cannot reach the centred
   timer or the level pill. The aria-label still names the mode. */
@media (max-width: 479px) {
  .park-cam__label { display: none; }
  .park-cam { padding: 0; }
}

/* --- road HUD (timer + parking progress) ---------------------------------- */
.park-road-hud {
  position: absolute;
  left: 50%;
  top: calc(var(--sai-top) + clamp(56px, 15vmin, 66px));
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  pointer-events: none;
  max-width: calc(100vw - var(--sai-left) - var(--sai-right) - 24px);
  font: 700 clamp(12px, 2.7vmin, 15px) system-ui, sans-serif;
  color: #fff;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.55);
}
.park-road-hud__time { white-space: nowrap; }
.park-road-hud__bar {
  width: clamp(110px, 34vw, 190px);
  height: clamp(8px, 1.5vmin, 10px);
  border-radius: 6px;
  background: rgba(10, 20, 30, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.4);
  overflow: hidden;
  opacity: 0;
  transition: opacity 0.2s;
}
.park-road-hud__fill {
  height: 100%;
  width: 0%;
  background: #34d399;
  transition: width 0.08s linear;
}

/* --- level complete / crash banners -------------------------------------- */
.game-banner {
  max-width: min(92vw, 560px);
  font-size: clamp(12px, 2.9vmin, 15px);
  padding: clamp(8px, 2vmin, 10px) clamp(12px, 3.4vmin, 18px);
}
.game-banner--error { font-size: clamp(16px, 5vmin, 22px); }

/* Portrait: keep the banner clear of the top HUD by centring it lower. */
@media (orientation: portrait) and (max-width: 599px) {
  .game-banner { top: calc(var(--sai-top) + 16px); }
}
`;

export function ensureResponsiveStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(RESPONSIVE_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = RESPONSIVE_STYLE_ID;
  style.textContent = RESPONSIVE_STYLES;
  document.head.appendChild(style);
}

/** Welcome (home) screen styles. Injected once by `WelcomeScreen`. */

export const WELCOME_STYLE_ID = 'park-welcome-styles';

export const WELCOME_STYLES = `
/* --- shell --------------------------------------------------------------- */
.park-welcome {
  position: fixed;
  inset: 0;
  z-index: 150;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: clamp(10px, 2.4vmin, 22px);
  padding:
    calc(var(--sai-top) + clamp(14px, 3vmin, 30px))
    calc(var(--sai-right) + clamp(16px, 3.4vmin, 34px))
    calc(var(--sai-bottom) + clamp(14px, 3vmin, 30px))
    calc(var(--sai-left) + clamp(16px, 3.4vmin, 34px));
  overflow: hidden;
  pointer-events: auto;
  touch-action: manipulation;
  color: #e9eff7;
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  text-align: center;
  background:
    radial-gradient(120% 90% at 50% 118%, rgba(12, 30, 44, 0.9), transparent 62%),
    radial-gradient(90% 70% at 78% -10%, rgba(255, 132, 66, 0.20), transparent 60%),
    radial-gradient(70% 60% at 12% 6%, rgba(56, 132, 214, 0.18), transparent 62%),
    linear-gradient(178deg, #0a1017 0%, #0a141d 46%, #060a0f 100%);
}
.park-welcome[hidden] { display: none; }

/* --- animated backdrop (CSS only: no WebGL, no RAF, GPU transforms) ------- */
.park-welcome__bg {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
.park-welcome__aurora {
  position: absolute;
  left: 50%;
  top: -32%;
  width: min(150vmax, 1600px);
  height: min(150vmax, 1600px);
  margin-left: calc(min(150vmax, 1600px) / -2);
  border-radius: 50%;
  background: conic-gradient(
    from 0deg,
    rgba(255, 122, 60, 0.16),
    rgba(58, 148, 232, 0.10) 22%,
    transparent 46%,
    rgba(255, 122, 60, 0.12) 72%,
    rgba(58, 148, 232, 0.08) 88%,
    rgba(255, 122, 60, 0.16)
  );
  filter: blur(46px);
  opacity: 0.75;
  animation: park-welcome-spin 46s linear infinite;
}
.park-welcome__road {
  position: absolute;
  left: 50%;
  bottom: -6%;
  width: 160%;
  max-width: 1500px;
  height: 46%;
  transform: translateX(-50%) perspective(520px) rotateX(64deg);
  transform-origin: 50% 100%;
  background-image:
    linear-gradient(rgba(146, 183, 214, 0.20) 1px, transparent 1px),
    linear-gradient(90deg, rgba(146, 183, 214, 0.16) 1px, transparent 1px);
  background-size: 64px 64px;
  mask-image: linear-gradient(to top, #000 6%, rgba(0, 0, 0, 0.55) 46%, transparent 88%);
  -webkit-mask-image: linear-gradient(to top, #000 6%, rgba(0, 0, 0, 0.55) 46%, transparent 88%);
  animation: park-welcome-drive 4.8s linear infinite;
  opacity: 0.85;
}
.park-welcome__horizon {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 31%;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(255, 168, 108, 0.32), transparent);
  opacity: 0.6;
}
/* Turntable ring + floating car mark: reads as a slowly rotating showcase. */
.park-welcome__ring {
  position: absolute;
  left: 50%;
  top: 50%;
  width: min(66vmin, 520px);
  aspect-ratio: 1;
  margin-left: calc(min(66vmin, 520px) / -2);
  margin-top: calc(min(66vmin, 520px) / -2);
  border-radius: 50%;
  border: 1px dashed rgba(255, 255, 255, 0.10);
  animation: park-welcome-spin 34s linear infinite reverse;
  opacity: 0.7;
}
.park-welcome__ring::before {
  content: '';
  position: absolute;
  top: -4px;
  left: 50%;
  width: 8px;
  height: 8px;
  margin-left: -4px;
  border-radius: 50%;
  background: #ff7d47;
  box-shadow: 0 0 14px 3px rgba(255, 125, 71, 0.6);
}

@keyframes park-welcome-spin {
  to { transform: rotate(360deg); }
}
@keyframes park-welcome-drive {
  to { background-position: 0 64px, 0 0; }
}
@keyframes park-welcome-float {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-6px); }
}

/* --- content ------------------------------------------------------------- */
.park-welcome__mark {
  width: clamp(52px, 9.5vmin, 76px);
  aspect-ratio: 1;
  filter: drop-shadow(0 12px 30px rgba(0, 0, 0, 0.5));
  animation: park-welcome-float 6.5s ease-in-out infinite;
}
.park-welcome__mark svg { display: block; width: 100%; height: 100%; }
.park-welcome__eyebrow {
  margin: 0;
  font-size: clamp(10px, 1.6vmin, 12px);
  font-weight: 800;
  letter-spacing: 0.32em;
  text-transform: uppercase;
  color: rgba(255, 178, 138, 0.9);
}
.park-welcome__logo {
  margin: 0;
  font-size: clamp(34px, 8.4vmin, 76px);
  line-height: 1.02;
  font-weight: 900;
  letter-spacing: -0.02em;
  background: linear-gradient(180deg, #ffffff 18%, #ffd7bf 62%, #ff9b62 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 8px 22px rgba(0, 0, 0, 0.55));
}
.park-welcome__logo em {
  font-style: normal;
  color: transparent;
  background: linear-gradient(180deg, #ffb488 10%, #ff6b35 92%);
  -webkit-background-clip: text;
  background-clip: text;
}
.park-welcome__message {
  margin: 0;
  font-size: clamp(15px, 3.2vmin, 22px);
  font-weight: 800;
  color: #f2f7fc;
}
.park-welcome__subtitle {
  margin: calc(clamp(10px, 2.4vmin, 22px) * -0.55) 0 0;
  max-width: 34ch;
  font-size: clamp(12px, 2.2vmin, 14px);
  line-height: 1.5;
  color: #9fb2c4;
}

/* --- actions ------------------------------------------------------------- */
.park-welcome__actions {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: clamp(8px, 1.8vmin, 12px);
  width: min(360px, 100%);
  margin-top: clamp(4px, 1.4vmin, 12px);
}
.park-welcome__play {
  width: 100%;
  min-height: 56px;
  padding: 14px 28px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  background: linear-gradient(180deg, #ff8a4f, #e8551c);
  color: #fff;
  font-size: clamp(16px, 2.8vmin, 20px);
  font-weight: 800;
  letter-spacing: 0.03em;
  cursor: pointer;
  touch-action: manipulation;
  box-shadow:
    0 14px 34px rgba(232, 85, 28, 0.34),
    inset 0 1px 0 rgba(255, 255, 255, 0.35);
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}
.park-welcome__play:hover { transform: translateY(-1px); }
.park-welcome__play:active { transform: scale(0.985); }
.park-welcome__play[aria-busy="true"] { opacity: 0.75; cursor: progress; }
.park-welcome__settings {
  min-height: 44px;
  padding: 8px 18px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.06);
  color: #cfdcea;
  font-size: clamp(12px, 2.2vmin, 14px);
  font-weight: 700;
  cursor: pointer;
  touch-action: manipulation;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}
.park-welcome__settings:active { transform: scale(0.97); }

/* --- exit (bottom right, small visually but >=44px target) --------------- */
.park-welcome__exit {
  position: absolute;
  right: calc(var(--sai-right) + clamp(10px, 2vmin, 16px));
  bottom: calc(var(--sai-bottom) + clamp(10px, 2vmin, 16px));
  min-height: 44px;
  min-width: 44px;
  padding: 0 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 11px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.05);
  color: #9dadbd;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  touch-action: manipulation;
}
.park-welcome__exit:active { transform: scale(0.97); }

/* --- modals (exit confirm + thanks) ------------------------------------- */
.park-welcome__modal {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  padding:
    calc(var(--sai-top) + 16px)
    calc(var(--sai-right) + 16px)
    calc(var(--sai-bottom) + 16px)
    calc(var(--sai-left) + 16px);
  background: rgba(4, 7, 10, 0.72);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}
.park-welcome__modal[hidden] { display: none; }
.park-welcome__card {
  width: min(400px, 100%);
  padding: clamp(18px, 3.4vmin, 28px);
  border-radius: 20px;
  background: linear-gradient(180deg, #14181f, #0d1116);
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
  display: flex;
  flex-direction: column;
  gap: 10px;
  text-align: center;
}
.park-welcome__card-title {
  margin: 0;
  font-size: clamp(17px, 3.2vmin, 22px);
  font-weight: 800;
}
.park-welcome__card-text {
  margin: 0;
  font-size: clamp(12px, 2.4vmin, 14px);
  line-height: 1.55;
  color: #9fb2c4;
}
.park-welcome__card-actions {
  display: flex;
  gap: 10px;
  margin-top: 6px;
}
.park-welcome__btn {
  flex: 1 1 0;
  min-height: 48px;
  padding: 10px 16px;
  border-radius: 13px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.07);
  color: #e6eef6;
  font-size: 14px;
  font-weight: 800;
  cursor: pointer;
  touch-action: manipulation;
}
.park-welcome__btn--primary {
  border-color: transparent;
  background: linear-gradient(180deg, #ff8a4f, #e8551c);
  color: #fff;
}
.park-welcome__btn--danger {
  border-color: rgba(255, 120, 120, 0.55);
  background: rgba(180, 24, 24, 0.32);
  color: #ffd7d7;
}
.park-welcome__btn:active { transform: scale(0.98); }

/* --- short landscape phones (e.g. 780x360) ------------------------------ */
@media (max-height: 430px) {
  .park-welcome {
    gap: clamp(6px, 1.4vmin, 10px);
    justify-content: center;
    padding-top: calc(var(--sai-top) + 10px);
    padding-bottom: calc(var(--sai-bottom) + 10px);
  }
  .park-welcome__mark { width: clamp(38px, 8vmin, 52px); }
  .park-welcome__logo { font-size: clamp(28px, 7.4vmin, 46px); }
  .park-welcome__message { font-size: clamp(13px, 2.8vmin, 16px); }
  .park-welcome__subtitle { display: none; }
  .park-welcome__actions { width: min(300px, 62vw); margin-top: 2px; }
  .park-welcome__play { min-height: 48px; padding: 9px 22px; font-size: 15px; }
  .park-welcome__settings { min-height: 44px; padding: 4px 14px; }
  .park-welcome__ring { width: min(58vmin, 300px); margin-left: calc(min(58vmin, 300px) / -2); margin-top: calc(min(58vmin, 300px) / -2); }
}

@media (prefers-reduced-motion: reduce) {
  .park-welcome__aurora,
  .park-welcome__road,
  .park-welcome__ring,
  .park-welcome__mark {
    animation: none;
  }
}
`;

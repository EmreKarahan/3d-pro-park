/** Garage tab styles (injected once by `GarageScreen`). */
export const GARAGE_STYLES = `
/* The garage fills the menu body (task 3): preview takes the free space, a
   sticky action bar at the bottom always keeps SEÇ reachable - even at
   780x360 where the old layout pushed it below the fold. */
.garage {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  height: auto;
}
.garage__stage {
  position: relative;
  flex: 1 1 0;
  width: 100%;
  min-height: 60px;
  max-height: 60dvh;
  border-radius: 16px;
  background:
    radial-gradient(ellipse at 50% 105%, rgba(90, 130, 170, 0.30), transparent 65%),
    linear-gradient(180deg, #191f27, #0e1217);
  border: 1px solid rgba(255, 255, 255, 0.12);
  overflow: hidden;
  touch-action: none;
  cursor: grab;
}
.garage__stage:active { cursor: grabbing; }
.garage__stage canvas { display: block; }
.garage__hint {
  position: absolute;
  right: 12px;
  bottom: 8px;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.4);
  pointer-events: none;
}
.garage__info {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 0 0 auto;
  min-width: 0;
}
.garage__title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 auto;
}
.garage__name {
  margin: 0;
  font-size: clamp(14px, 2.4vmin, 20px);
  font-weight: 800;
  letter-spacing: 0.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.garage__badge {
  flex: 0 0 auto;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.08em;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(46, 204, 113, 0.2);
  color: #7ff0b0;
  border: 1px solid rgba(46, 204, 113, 0.5);
}
.garage__meta {
  margin: 0;
  font-size: 11px;
  color: #9fb0c2;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* Single-line, horizontally scrollable paint strip: the swatches stay on the
   first screen no matter how many colours a car has. */
.garage__swatches {
  display: flex;
  flex-wrap: nowrap;
  gap: 8px;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 2px 2px 4px;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-x;
}
.garage__swatches::-webkit-scrollbar { display: none; }
.garage__swatch {
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  padding: 0;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.3);
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
.garage__swatch[aria-pressed="true"] {
  border-color: #fff;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.35);
  transform: scale(1.1);
}
/* --- sticky action bar --------------------------------------------------- */
.garage__bar {
  position: sticky;
  bottom: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  margin-top: auto;
  padding: 8px 0 2px;
  background: linear-gradient(0deg, #0d1116 72%, rgba(13, 17, 22, 0));
}
.garage__nav {
  flex: 0 0 auto;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(12, 15, 19, 0.72);
  color: #fff;
  font-size: 22px;
  line-height: 1;
  font-weight: 700;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.garage__nav:hover { background: rgba(255, 107, 53, 0.85); }
.garage__select {
  flex: 0 0 auto;
  min-width: 84px;
  min-height: 44px;
  padding: 10px 18px;
  border-radius: 12px;
  border: none;
  background: linear-gradient(180deg, #ff7d47, #e8551c);
  color: #fff;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.06em;
  cursor: pointer;
  touch-action: manipulation;
}
.garage__select[disabled] {
  background: rgba(46, 204, 113, 0.22);
  color: #7ff0b0;
  border: 1px solid rgba(46, 204, 113, 0.45);
  cursor: default;
}
@media (max-height: 400px) {
  .garage { gap: 6px; }
  .garage__stage { min-height: 56px; }
  .garage__meta { display: none; }
  .garage__swatch { width: 28px; height: 28px; }
  .garage__nav { width: 40px; height: 40px; }
}
@media (max-width: 520px) {
  .garage__name { font-size: 15px; }
}
`;

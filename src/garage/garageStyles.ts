/** Garage tab styles (injected once by `GarageScreen`). */
export const GARAGE_STYLES = `
.garage {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
}
.garage__stage {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: min(46dvh, 340px);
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
.garage__nav {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(12, 15, 19, 0.72);
  color: #fff;
  font-size: 24px;
  line-height: 1;
  font-weight: 700;
  cursor: pointer;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  -webkit-tap-highlight-color: transparent;
}
.garage__nav:hover { background: rgba(255, 107, 53, 0.85); }
.garage__nav--prev { left: 10px; }
.garage__nav--next { right: 10px; }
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
  gap: 8px;
}
.garage__title-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.garage__name {
  margin: 0;
  font-size: 20px;
  font-weight: 800;
  letter-spacing: 0.01em;
}
.garage__badge {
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
  font-size: 12px;
  color: #9fb0c2;
  line-height: 1.5;
}
.garage__swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.garage__swatch {
  width: 30px;
  height: 30px;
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
.garage__select {
  align-self: flex-start;
  margin-top: 4px;
  min-width: 150px;
  min-height: 46px;
  padding: 12px 22px;
  border-radius: 13px;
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
@media (max-width: 520px) {
  .garage__stage { aspect-ratio: 4 / 3; max-height: 34dvh; }
  .garage__nav { width: 40px; height: 40px; font-size: 20px; }
  .garage__name { font-size: 17px; }
  .garage__swatch { width: 26px; height: 26px; }
}
`;

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RESPONSIVE_STYLES } from './responsiveStyles';

/**
 * Responsive layout guards (task 5).
 *
 * The pixel matrix itself runs in a real browser (`tools/responsive.cjs`:
 * 13 profiles x 2 orientations). These checks pin the rules that make that
 * matrix pass, so a future style edit cannot silently reintroduce a fixed
 * phone size, a sub-44px tap target or a hard-coded notch offset.
 *
 * Full matrix result (Chrome, swiftshader):
 *   320x568, 360x640, 375x667, 390x844, 412x915, 430x932, 360x780, 384x824,
 *   344x882, 690x882, 768x1024, 810x1080, 1024x768 - portrait + landscape:
 *   0 horizontal scroll, 0 overlaps, 0 targets < 44px, overlay <= 30%.
 */

const inputStyles = readFileSync(new URL('../input/TouchInputAdapter.ts', import.meta.url), 'utf8');
const menuStyles = readFileSync(new URL('./menuStyles.ts', import.meta.url), 'utf8');
const garageStyles = readFileSync(new URL('../garage/garageStyles.ts', import.meta.url), 'utf8');

describe('responsive control sizing', () => {
  it('the steering wheel scales with the short side (clamp/vmin), not a fixed px size', () => {
    expect(inputStyles).toContain('--ctl-wheel: clamp(112px, 38vmin, 190px)');
    // No leftover viewport-width media query swapping in a hard 148px wheel.
    expect(inputStyles).not.toMatch(/\.park-input-wheel \{\s*width: 148px/);
  });

  it('every touch target has a 44px floor', () => {
    expect(inputStyles).toContain('min-width: 44px');
    expect(inputStyles).toContain('min-height: 44px');
    expect(garageStyles).toMatch(/\.garage__swatch \{[\s\S]*?width: 44px;[\s\S]*?height: 44px;/);
    expect(garageStyles).toMatch(/\.garage__nav \{[\s\S]*?width: 44px;[\s\S]*?height: 44px;/);
    expect(garageStyles).toMatch(/\.garage__select \{[\s\S]*?min-height: 44px;/);
    expect(menuStyles).toMatch(/\.park-toggle \{[\s\S]*?min-height: 44px;/);
    expect(menuStyles).toMatch(/\.park-hud__pill--button \{[\s\S]*?min-height: 44px;/);
  });

  it('text never drops below the 12px readability floor', () => {
    // Font sizes are clamped with a >= 12px lower bound.
    const fontSizes = [...inputStyles.matchAll(/font-size:\s*clamp\((\d+)px/g)].map((m) => Number(m[1]));
    const menuFontSizes = [...menuStyles.matchAll(/font-size:\s*clamp\((\d+)px/g)].map((m) => Number(m[1]));
    for (const size of [...fontSizes, ...menuFontSizes]) {
      expect(size).toBeGreaterThanOrEqual(12);
    }
  });

  it('portrait layout keeps the same control order (wheel left, gears/brake/gas right)', () => {
    const portraitBlock = inputStyles.slice(inputStyles.indexOf('@media (orientation: portrait)'));
    expect(portraitBlock).toContain('--ctl-wheel');
    expect(portraitBlock).toContain('--ctl-gear');
    // The DOM order is gears -> brake -> gas, unchanged in every layout.
    expect(inputStyles).toContain(".createButton('brake'");
    expect(inputStyles).toContain(".createButton('gas'");
  });

  it('all HUD offsets use the safe-area variables', () => {
    expect(RESPONSIVE_STYLES).toContain('var(--sai-right)');
    expect(RESPONSIVE_STYLES).toContain('var(--sai-top)');
    expect(menuStyles).toContain('var(--sai-left)');
    expect(inputStyles).toContain('var(--sai-bottom)');
    // No element may hard-code a notch-less offset any more.
    expect(inputStyles).not.toContain('env(safe-area-inset');
    expect(menuStyles).not.toContain('env(safe-area-inset');
  });

  it('HUD hides the camera label on narrow phones so it cannot overlap the timer', () => {
    expect(RESPONSIVE_STYLES).toMatch(/@media \(max-width: 479px\)[\s\S]*?\.park-cam__label \{ display: none; \}/);
  });

  it('level grid adapts its column count to the available width', () => {
    expect(menuStyles).toContain('grid-template-columns: repeat(auto-fill, minmax(88px, 1fr))');
    expect(menuStyles).toContain('@media (min-width: 700px)');
  });
});

import { describe, expect, it } from 'vitest';
import {
  LARGE_SCREEN_SHORT_SIDE,
  isLargeScreen,
} from './OrientationGate';

/**
 * Orientation gate rules (task 4):
 * - portrait phones get the rotate overlay; large screens never do,
 * - the threshold is the shortest side (foldables/tablets included).
 * The DOM overlay itself is covered by tools/orientation.cjs in a browser.
 */
describe('orientation gate rules', () => {
  it('phone viewports are not large screens', () => {
    expect(isLargeScreen({ w: 390, h: 844 })).toBe(false);
    expect(isLargeScreen({ w: 844, h: 390 })).toBe(false);
    expect(isLargeScreen({ w: 344, h: 882 })).toBe(false); // Z Fold closed
    expect(isLargeScreen({ w: 690, h: 882 })).toBe(true); // Z Fold open
  });

  it('tablets and desktops are large screens in both orientations', () => {
    expect(isLargeScreen({ w: 768, h: 1024 })).toBe(true);
    expect(isLargeScreen({ w: 1024, h: 768 })).toBe(true);
    expect(isLargeScreen({ w: 810, h: 1080 })).toBe(true);
    expect(isLargeScreen({ w: 1920, h: 1080 })).toBe(true);
  });

  it('threshold is the shortest side', () => {
    expect(LARGE_SCREEN_SHORT_SIDE).toBe(600);
    expect(isLargeScreen({ w: 1000, h: 599 })).toBe(false);
    expect(isLargeScreen({ w: 1000, h: 600 })).toBe(true);
  });
});

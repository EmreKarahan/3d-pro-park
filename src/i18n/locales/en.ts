import type { TranslationTree } from '../types';

/**
 * English dictionary (default language).
 *
 * Keep strings short: they are game UI, read at a glance on a phone.
 * Values support `{name}` interpolation; pass `n` (or `count`) to pick a
 * plural form, e.g. `level.title: { one: 'Level {n}', other: 'Levels {n}' }`.
 */
export const en: TranslationTree = {
  app: {
    name: '3D Pro Park',
  },
  common: {
    ok: 'OK',
    close: 'Close',
    on: 'ON',
    off: 'OFF',
    back: 'Back',
  },
  level: {
    title: 'Level {n}',
    remaining: {
      one: '{n} level left',
      other: '{n} levels left',
    },
  },
  hud: {
    level: 'Level {n}/{total}',
    menu: 'Menu',
    stars: 'Stars: {n}',
    time: '{seconds} s',
    camera: 'Camera',
    cameraAria: 'Change camera mode',
    cameraAriaWithMode: 'Camera mode: {mode}. Tap to change.',
  },
  menu: {
    title: '3D Pro Park',
    tabs: {
      levels: 'Levels',
      garage: 'Garage',
      settings: 'Settings',
    },
    close: 'Close menu',
    closeAria: 'Close menu',
    headings: {
      levels: 'Select Level',
      garage: 'Garage',
      settings: 'Settings',
    },
  },
};

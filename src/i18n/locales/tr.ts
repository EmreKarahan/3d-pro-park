import type { TranslationTree } from '../types';

/**
 * Turkish dictionary.
 *
 * The original in-game Turkish copy; keys mirror `en.ts` exactly.
 */
export const tr: TranslationTree = {
  app: {
    name: '3D Pro Park',
  },
  common: {
    ok: 'Tamam',
    close: 'Kapat',
    on: 'AÇIK',
    off: 'KAPALI',
    back: 'Geri',
  },
  level: {
    title: 'Bölüm {n}',
    remaining: {
      one: '{n} bölüm kaldı',
      other: '{n} bölüm kaldı',
    },
  },
  hud: {
    level: 'Bölüm {n}/{total}',
    menu: 'Menü',
    stars: 'Yıldız: {n}',
    time: '{seconds} sn',
    camera: 'Kamera',
    cameraAria: 'Kamera modunu değiştir',
    cameraAriaWithMode: 'Kamera modu: {mode}. Değiştirmek için dokun.',
  },
  menu: {
    title: '3D Pro Park',
    tabs: {
      levels: 'Bölümler',
      garage: 'Garaj',
      settings: 'Ayarlar',
    },
    close: 'Menüyü kapat',
    closeAria: 'Menüyü kapat',
    headings: {
      levels: 'Bölüm Seç',
      garage: 'Garaj',
      settings: 'Ayarlar',
    },
  },
};

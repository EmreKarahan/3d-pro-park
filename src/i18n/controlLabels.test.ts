import { describe, expect, it } from 'vitest';
import { de } from './locales/de';
import { en } from './locales/en';
import { es } from './locales/es';
import { fr } from './locales/fr';
import { tr } from './locales/tr';
import type { TranslationTree } from './types';

/**
 * On-screen control labels must fit their fixed-size buttons.
 *
 * The horn pad is a ~48px circle and the pedals are ~48-64px wide, at 12px text.
 * A long word silently overflows ("KLAXON", "BREMSE"), so the short labels are
 * budgeted here: roughly 92px of text per line at 12px bold system font.
 *
 * Budget: 8 characters is comfortably safe, 10 is the hard stop. (The actual
 * rendered widths are measured in `tools/i18n-controls.cjs`; this test fails
 * fast on an obviously too-long translation.)
 */
const MAX_LABEL_CHARS = 10;

function leaves(tree: TranslationTree, prefix = ''): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.push([path, value]);
    else if (value && typeof value === 'object') out.push(...leaves(value as TranslationTree, path));
  }
  return out;
}

const CONTROL_KEYS = ['controls.horn', 'controls.brake', 'controls.gas', 'controls.dragHint'];

describe.each([
  ['en', en],
  ['tr', tr],
  ['de', de],
  ['fr', fr],
  ['es', es],
] as const)('control labels fit their buttons: %s', (code, dictionary) => {
  it('keeps every fixed-size control label short', () => {
    const map = new Map(leaves(dictionary));
    for (const key of CONTROL_KEYS) {
      const value = map.get(key);
      expect(value, `${code} missing ${key}`).toBeDefined();
      expect((value ?? '').length, `${code} ${key} = "${value}"`).toBeLessThanOrEqual(MAX_LABEL_CHARS);
    }
  });

  it('the full word still lives in the accessible name', () => {
    const map = new Map(leaves(dictionary));
    // The aria labels are NOT length-bound: they are read, not laid out.
    const aria = map.get('controls.hornAria') ?? '';
    expect(aria.length, `${code} hornAria`).toBeGreaterThan(2);
    const brake = map.get('controls.brake') ?? '';
    expect(brake).not.toHaveLength(0);
  });
});

describe('the horn label is abbreviated, not removed', () => {
  it('French uses "KLAX" with "Klaxon" as the accessible name', () => {
    expect(fr.controls).toMatchObject({ horn: 'KLAX' });
    const map = new Map(leaves(fr as TranslationTree));
    expect(map.get('controls.hornAria')).toBe('Klaxon');
  });

  it('gas stays a short, conventional label in every language', () => {
    for (const dictionary of [en, tr, de, fr]) {
      const map = new Map(leaves(dictionary as TranslationTree));
      expect((map.get('controls.gas') ?? '').length).toBeLessThanOrEqual(MAX_LABEL_CHARS);
    }
  });
});

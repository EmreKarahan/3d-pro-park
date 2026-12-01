import { describe, expect, it } from 'vitest';
import { en } from './locales/en';
import { tr } from './locales/tr';
import { de } from './locales/de';
import { LANGUAGE_INFO, SUPPORTED_LANGUAGES, setLanguage, t } from './index';
import type { TranslationLeaf, TranslationTree } from './types';

/**
 * Dictionary parity (task: add German).
 *
 * Every bundled language must expose EXACTLY the English key set - no missing
 * key (which would silently fall back) and no extra key (which would never be
 * used) - and keep every `{placeholder}` of the English source so values are
 * never dropped at render time.
 */

const LEAVES: Array<[string, TranslationLeaf]> = [];

/** Keys that only ever appear on a plural record. */
const PLURAL_FORMS = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);

/** True for `{ one, other }`-style records (never for `{ name }` branches). */
function isPluralRecord(value: object): boolean {
  const entries = Object.entries(value);
  return entries.length > 0 && entries.every(([key, entry]) => PLURAL_FORMS.has(key) && typeof entry === 'string');
}

function walk(tree: TranslationTree, prefix = ''): void {
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      LEAVES.push([path, value]);
      continue;
    }
    if (value && typeof value === 'object' && isPluralRecord(value)) {
      LEAVES.push([path, value as TranslationLeaf]);
      continue;
    }
    if (value && typeof value === 'object') walk(value as TranslationTree, path);
  }
}
walk(en);

/** Flat path list of a dictionary. */
function paths(tree: TranslationTree): string[] {
  const out: string[] = [];
  const visit = (node: TranslationTree, prefix: string): void => {
    for (const [key, value] of Object.entries(node)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (typeof value === 'string') out.push(path);
      else if (value && typeof value === 'object') {
        if (isPluralRecord(value)) out.push(path);
        else visit(value as TranslationTree, path);
      }
    }
  };
  visit(tree, '');
  return out.sort();
}

/** Placeholder names used by a leaf (all plural forms included). */
function placeholders(leaf: TranslationLeaf): string[] {
  const texts = typeof leaf === 'string' ? [leaf] : Object.values(leaf).filter((v): v is string => typeof v === 'string');
  const found = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(/\{(\w+)\}/g)) found.add(match[1]!);
  }
  return [...found].sort();
}

const EN_PATHS = paths(en);

describe.each([
  ['tr', tr],
  ['de', de],
] as const)('dictionary parity: %s', (code, dictionary) => {
  it('has exactly the English key set', () => {
    const own = paths(dictionary);
    const missing = EN_PATHS.filter((path) => !own.includes(path));
    const extra = own.filter((path) => !EN_PATHS.includes(path));
    expect(missing, `missing keys in ${code}`).toEqual([]);
    expect(extra, `unexpected keys in ${code}`).toEqual([]);
  });

  it('keeps every {placeholder} of the English value', () => {
    for (const [path, leaf] of LEAVES) {
      const translated = ownLeaf(dictionary, path);
      expect(translated, `${code} is missing ${path}`).toBeDefined();
      if (translated === undefined) continue;
      expect(placeholders(translated), `${code} placeholders for ${path}`).toEqual(placeholders(leaf));
    }
  });

  it('has no empty value', () => {
    for (const [path] of LEAVES) {
      const translated = ownLeaf(dictionary, path);
      const texts = typeof translated === 'string' ? [translated] : Object.values(translated ?? {});
      for (const text of texts) {
        expect(String(text).trim(), `${code} empty value at ${path}`).not.toBe('');
      }
    }
  });
});

function ownLeaf(tree: TranslationTree, path: string): TranslationLeaf | undefined {
  let node: unknown = tree;
  for (const part of path.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node === 'string') return node;
  if (node && typeof node === 'object') return node as TranslationLeaf;
  return undefined;
}

describe('german is registered and selectable', () => {
  it('is listed after the existing languages', () => {
    expect(SUPPORTED_LANGUAGES).toEqual(['en', 'tr', 'de']);
  });

  it('the picker shows it as "Deutsch"', () => {
    const info = LANGUAGE_INFO.find((entry) => entry.code === 'de');
    expect(info?.label).toBe('Deutsch');
  });

  it('switching to German translates the UI and keeps brand copy', () => {
    setLanguage('de');
    expect(t('welcome.play')).toBe('Spielen');
    expect(t('menu.tabs.settings')).toBe('Einstellungen');
    expect(t('crash.wall')).toBe('Absperrung getroffen!');
    expect(t('level.1.name')).toBe('Erste Schritte');
    expect(t('level.50.name')).toBe('Legenden-Finale');
    expect(t('vehicle.truck.name')).toBe('Fracht-Lkw');
    expect(t('controls.gearStopToast')).toBe('Erst anhalten');
    // Parameters still interpolate.
    expect(t('level.title', { n: 5 })).toBe('Level 5');
    expect(t('hud.level', { n: 3, total: 50 })).toBe('Level 3/50');
    // Brand wordmark is not translated.
    expect(t('welcome.wordmarkLead')).toBe('3D ');
    expect(t('welcome.wordmarkAccent')).toBe('Pro');
    setLanguage('en');
  });

  it('German plural forms work through Intl.PluralRules', () => {
    setLanguage('de');
    expect(t('level.remaining', { n: 1 })).toBe('1 Level übrig');
    expect(t('level.remaining', { n: 7 })).toBe('7 Level übrig');
    setLanguage('en');
  });
});

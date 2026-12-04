import { describe, expect, it } from 'vitest';
import { en } from './locales/en';
import { tr } from './locales/tr';
import { de } from './locales/de';
import { fr } from './locales/fr';
import { es } from './locales/es';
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
  ['fr', fr],
  ['es', es],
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
      // The wordmark is split into lead/accent/tail for styling; a brand name
      // with no tail (e.g. "Master Parking") legitimately leaves it empty.
      if (path === 'welcome.wordmarkTail') continue;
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

/** Every `[dotted path, value]` pair of a dictionary (plural records expanded). */
function allLeaves(tree: TranslationTree, prefix = ''): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      out.push([path, value]);
      continue;
    }
    if (value && typeof value === 'object') {
      const entries = Object.entries(value);
      const isPlural = entries.length > 0 && entries.every(([k, v]) => /^(zero|one|two|few|many|other)$/.test(k) && typeof v === 'string');
      if (isPlural) {
        for (const [form, text] of entries) out.push([`${path}.${form}`, String(text)]);
        continue;
      }
      out.push(...allLeaves(value as TranslationTree, path));
    }
  }
  return out;
}

describe('german is registered and selectable', () => {
  it('is listed among the supported languages', () => {
    expect(SUPPORTED_LANGUAGES).toContain('de');
    expect(SUPPORTED_LANGUAGES.indexOf('de')).toBeGreaterThan(0);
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
    expect(t('welcome.wordmarkLead')).toBe('Master ');
    expect(t('welcome.wordmarkAccent')).toBe('Parking');
    setLanguage('en');
  });

  it('German plural forms work through Intl.PluralRules', () => {
    setLanguage('de');
    expect(t('level.remaining', { n: 1 })).toBe('1 Level übrig');
    expect(t('level.remaining', { n: 7 })).toBe('7 Level übrig');
    setLanguage('en');
  });
});

describe('french is registered and selectable', () => {
  it('is listed among the supported languages', () => {
    expect(SUPPORTED_LANGUAGES).toContain('fr');
    expect(SUPPORTED_LANGUAGES.indexOf('fr')).toBeGreaterThan(0);
  });

  it('the picker shows it as "Français"', () => {
    const info = LANGUAGE_INFO.find((entry) => entry.code === 'fr');
    expect(info?.label).toBe('Français');
  });

  it('switching to French translates the UI and keeps brand copy', () => {
    setLanguage('fr');
    expect(t('welcome.play')).toBe('Jouer');
    expect(t('welcome.exitConfirm')).toBe('Quitter');
    expect(t('welcome.exitCancel')).toBe('Continuer');
    expect(t('menu.tabs.settings')).toBe('Réglages');
    expect(t('level.1.name')).toBe('Premiers pas');
    expect(t('level.4.name')).toBe('Créneau');
    expect(t('level.50.name')).toBe('Finale légendaire');
    expect(t('vehicle.truck.name')).toBe('Camion de fret');
    expect(t('controls.gearStopToast')).toBe('Arrête-toi d’abord');
    expect(t('level.title', { n: 5 })).toBe('Niveau 5');
    expect(t('hud.level', { n: 3, total: 50 })).toBe('Niveau 3/50');
    expect(t('welcome.wordmarkAccent')).toBe('Parking');
    setLanguage('en');
  });

  it('keeps French narrow-no-break spaces before ! ? : so lines never start with punctuation', () => {
    setLanguage('fr');
    const lines = [
      t('welcome.message'),
      t('welcome.exitTitle'),
      t('welcome.thanksTitle'),
      t('crash.generic'),
      t('crash.wall'),
      t('crash.cone'),
      t('crash.vehicle'),
      t('hud.cameraAriaWithMode', { mode: 'X' }),
      t('banner.allDone'),
      t('banner.levelComplete', { index: 1, stars: 3, seconds: '12.0' }),
      t('garage.dragHint'),
      t('boot.containerMissing'),
    ].filter((line): line is string => typeof line === 'string');
    for (const line of lines) {
      // A plain space before French punctuation is a typography bug.
      expect(line, line).not.toMatch(/ [!:?;]/);
      // …it must be a narrow no-break space (or a no-break space).
      for (const match of line.matchAll(/([!:?;])/g)) {
        const char = line[match.index! - 1];
        if (char === undefined || !/[A-Za-zÀ-ÿ\d…»]/.test(char)) continue;
        expect(['\u202F', '\u00A0'], `${line} before "${match[1]}"`).toContain(char);
      }
    }
    setLanguage('en');
  });

  it('French plural forms work through Intl.PluralRules', () => {
    setLanguage('fr');
    expect(t('level.remaining', { n: 1 })).toBe('1 niveau restant');
    expect(t('level.remaining', { n: 7 })).toBe('7 niveaux restants');
    setLanguage('en');
  });
});

describe('spanish is registered and selectable', () => {
  it('is listed among the supported languages', () => {
    expect(SUPPORTED_LANGUAGES).toContain('es');
    expect(SUPPORTED_LANGUAGES.indexOf('es')).toBeGreaterThan(0);
  });

  it('the picker shows it as "Español"', () => {
    const info = LANGUAGE_INFO.find((entry) => entry.code === 'es');
    expect(info?.label).toBe('Español');
  });

  it('switching to Spanish translates the UI and keeps brand copy', () => {
    setLanguage('es');
    expect(t('welcome.play')).toBe('Jugar');
    expect(t('welcome.exitCancel')).toBe('Seguir jugando');
    expect(t('welcome.exitConfirm')).toBe('Salir');
    expect(t('menu.tabs.settings')).toBe('Ajustes');
    expect(t('level.1.name')).toBe('Primeros pasos');
    expect(t('level.5.name')).toBe('Marcha atrás');
    expect(t('level.50.name')).toBe('Final de leyenda');
    expect(t('vehicle.truck.name')).toBe('Camión de carga');
    expect(t('controls.gearStopToast')).toBe('Detente primero');
    expect(t('level.title', { n: 5 })).toBe('Nivel 5');
    expect(t('hud.level', { n: 3, total: 50 })).toBe('Nivel 3/50');
    expect(t('welcome.wordmarkAccent')).toBe('Parking');
    setLanguage('en');
  });

  it('every opening ¿ / ¡ is paired with its closing mark', () => {
    setLanguage('es');
    const all = allLeaves(es as TranslationTree);
    for (const [path, value] of all) {
      const opensQ = (value.match(/¿/g) ?? []).length;
      expect(opensQ, `${path}: "¿" without "?"`).toBe((value.match(/\?/g) ?? []).length);
      const opensE = (value.match(/¡/g) ?? []).length;
      expect(opensE, `${path}: "¡" without "!"`).toBe((value.match(/!/g) ?? []).length);
      // Neither mark may ever start a *continued* line inside a sentence.
      expect(value, `${path} starts with a bare "?"`).not.toMatch(/^\?/);
      expect(value, `${path} starts with a bare "!"`).not.toMatch(/^!/);
    }
    setLanguage('en');
  });

  it('uses neutral vocabulary (estacionar family, not Spain-only "aparcar")', () => {
    const texts = allLeaves(es as TranslationTree)
      .map(([, value]) => value)
      .join(' ')
      .toLowerCase();
    expect(texts).not.toContain('aparcar');
    expect(texts).not.toContain('aparcamiento');
    expect(texts).toContain('estaciona');
  });

  it('Spanish plural forms work through Intl.PluralRules', () => {
    setLanguage('es');
    expect(t('level.remaining', { n: 1 })).toBe('1 nivel restante');
    expect(t('level.remaining', { n: 7 })).toBe('7 niveles restantes');
    setLanguage('en');
  });
});

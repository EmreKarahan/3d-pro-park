import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_INFO,
  LANGUAGE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  formatDuration,
  formatNumber,
  getLanguage,
  onLanguageChange,
  readStoredLanguage,
  resetLanguageListeners,
  setDictionaryForTest,
  setLanguage,
  t,
} from './index';

/**
 * i18n core (task: multi-language support, English by default).
 *
 * Covers dotted lookup, interpolation, plurals via Intl.PluralRules, the
 * English -> key fallback chain, number/duration formatting, persistence and
 * the change event that lets the UI repaint without a reload.
 */

/** Minimal in-memory localStorage (the Node test env has none). */
function installStorage(initial: Record<string, string> = {}): void {
  const data = new Map(Object.entries(initial));
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, String(value)),
      removeItem: (key: string) => void data.delete(key),
      clear: () => data.clear(),
      key: (i: number) => [...data.keys()][i] ?? null,
      get length() {
        return data.size;
      },
    },
  });
}

beforeEach(() => {
  resetLanguageListeners();
  setLanguage('en');
});

afterEach(() => {
  resetLanguageListeners();
  setLanguage('en');
  setDictionaryForTest('tr', null);
  setDictionaryForTest('en', null);
});

describe('language metadata', () => {
  it('ships English + Turkish + German + French + Spanish with English as the default', () => {
    expect(DEFAULT_LANGUAGE).toBe('en');
    expect(SUPPORTED_LANGUAGES).toEqual(['en', 'tr', 'de', 'fr', 'es']);
    expect(LANGUAGE_INFO.map((entry) => entry.label)).toEqual([
      'English',
      'Türkçe',
      'Deutsch',
      'Français',
      'Español',
    ]);
  });

  it('defaults to English when nothing is stored', () => {
    installStorage();
    expect(readStoredLanguage()).toBe('en');
  });

  it('reads a valid stored choice and ignores an invalid one', () => {
    installStorage({ [LANGUAGE_STORAGE_KEY]: 'tr' });
    expect(readStoredLanguage()).toBe('tr');
    installStorage({ [LANGUAGE_STORAGE_KEY]: 'klingon' });
    expect(readStoredLanguage()).toBe('en');
  });

  it('survives a storage that throws (private mode)', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem() {
          throw new Error('denied');
        },
        setItem() {
          throw new Error('denied');
        },
      },
    });
    expect(readStoredLanguage()).toBe('en');
    expect(() => setLanguage('tr')).not.toThrow();
    expect(getLanguage()).toBe('tr');
  });
});

describe('translation lookup', () => {
  it('resolves nested dotted keys', () => {
    expect(t('menu.tabs.levels')).toBe('Levels');
    expect(t('menu.headings.garage')).toBe('Garage');
  });

  it('switches dictionaries with the active language', () => {
    setLanguage('tr');
    expect(t('menu.tabs.levels')).toBe('Bölümler');
    expect(t('menu.headings.garage')).toBe('Garaj');
  });

  it('interpolates named parameters', () => {
    expect(t('level.title', { n: 5 })).toBe('Level 5');
    expect(t('hud.level', { n: 3, total: 50 })).toBe('Level 3/50');
  });

  it('leaves unknown placeholders untouched', () => {
    expect(t('level.title', { other: 1 })).toBe('Level {n}');
  });

  it('falls back to English when the active language lacks a key', () => {
    // A Turkish tree that is missing `menu.tabs.settings`.
    setDictionaryForTest('tr', {
      menu: { tabs: { levels: 'Bölümler', garage: 'Garaj' } },
    });
    setLanguage('tr');
    expect(t('menu.tabs.levels')).toBe('Bölümler');
    expect(t('menu.tabs.settings')).toBe('Settings');
  });

  it('falls back to the key itself when neither language has it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(t('does.not.exist')).toBe('does.not.exist');
    warn.mockRestore();
  });

  it('returns the key for a branch path that is not a leaf', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(t('menu.tabs')).toBe('menu.tabs');
    warn.mockRestore();
  });
});

describe('plurals', () => {
  it('picks the plural form with Intl.PluralRules', () => {
    expect(t('level.remaining', { n: 1 })).toBe('1 level left');
    expect(t('level.remaining', { n: 0 })).toBe('0 levels left');
    expect(t('level.remaining', { n: 7 })).toBe('7 levels left');
  });

  it('accepts an explicit count option', () => {
    expect(t('level.remaining', { count: 1, params: { n: 1 } })).toBe('1 level left');
  });

  it('uses the same template for Turkish (no plural difference there)', () => {
    setLanguage('tr');
    expect(t('level.remaining', { n: 1 })).toBe('1 bölüm kaldı');
    expect(t('level.remaining', { n: 4 })).toBe('4 bölüm kaldı');
  });
});

describe('number and duration formatting', () => {
  it('formats numbers per language', () => {
    setLanguage('en');
    expect(formatNumber(1234.5)).toBe('1,234.5');
    setLanguage('tr');
    expect(formatNumber(1234.5)).toBe('1.234,5');
  });

  it('formats the HUD duration with the language unit', () => {
    setLanguage('en');
    expect(formatDuration(1.44)).toBe('1.4 s');
    setLanguage('tr');
    // Turkish uses a decimal comma.
    expect(formatDuration(1.44)).toBe('1,4 sn');
  });

  it('never shows a negative duration', () => {
    setLanguage('en');
    expect(formatDuration(-3)).toBe('0.0 s');
  });
});

describe('language changes', () => {
  it('notifies subscribers once per change and updates the document lang', () => {
    installStorage();
    const langAttribute: string[] = [];
    const originalDocument = (globalThis as { document?: unknown }).document;
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        documentElement: {
          set lang(value: string) {
            langAttribute.push(value);
          },
        },
      },
    });
    const seen: string[] = [];
    const off = onLanguageChange((language) => seen.push(language));

    setLanguage('tr');
    expect(seen).toEqual(['tr']);
    expect(langAttribute).toContain('tr');
    expect(globalThis.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('tr');

    // Setting the same language again is a no-op for subscribers.
    setLanguage('tr');
    expect(seen).toEqual(['tr']);

    setLanguage('en');
    expect(seen).toEqual(['tr', 'en']);

    off();
    setLanguage('tr');
    expect(seen).toEqual(['tr', 'en']);

    Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
  });

  it('unsubscribe stops later notifications', () => {
    let calls = 0;
    const off = onLanguageChange(() => {
      calls += 1;
    });
    setLanguage('tr');
    expect(calls).toBe(1);
    off();
    setLanguage('en');
    expect(calls).toBe(1);
  });

  it('ignores an unsupported language code', () => {
    setLanguage('en');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    setLanguage('xx' as any);
    expect(getLanguage()).toBe('en');
  });
});

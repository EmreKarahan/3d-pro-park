import { en } from './locales/en';
import { tr } from './locales/tr';
import { de } from './locales/de';
import { fr } from './locales/fr';
import { es } from './locales/es';
import {
  DEFAULT_LANGUAGE,
  SUPPORTED_LANGUAGES,
  type Language,
  type LanguageInfo,
  type TranslateOptions,
  type TranslationLeaf,
  type TranslationParams,
  type TranslationTree,
} from './types';

/**
 * Tiny, dependency-free i18n.
 *
 * - Dictionaries are nested TS objects bundled with the app (offline, no
 *   server). Adding a language is one new `locales/<code>.ts` file plus one
 *   line in `DICTIONARIES` / `LANGUAGE_INFO` below.
 * - The chosen language lives in `localStorage['park.language']` (guarded by
 *   try/catch so private mode / disabled storage never breaks boot) and is
 *   read synchronously, so the very first render is already correct.
 * - `onLanguageChange` lets the UI repaint in place (no reload). The
 *   `<html lang>` attribute is kept in sync too.
 * - Missing keys fall back to English, then to the key itself; in development
 *   a console warning names the key.
 */

export const LANGUAGE_STORAGE_KEY = 'park.language';

/** Registry: a new language is one entry here. */
const BUNDLED_DICTIONARIES: Record<Language, TranslationTree> = { en, tr, de, fr, es };
const dictionaries: Record<Language, TranslationTree> = { ...BUNDLED_DICTIONARIES };

/**
 * Test seam: temporarily replace one dictionary (null restores the bundled
 * one). Production code never calls this.
 */
export function setDictionaryForTest(language: Language, tree: TranslationTree | null): void {
  dictionaries[language] = tree ?? BUNDLED_DICTIONARIES[language];
}

/**
 * Language name in its OWN language, e.g. `en` -> "English", `tr` -> "Türkçe".
 * Comes from `Intl.DisplayNames`, so adding a language needs no new copy here
 * (and the picker stays correct on every platform locale).
 */
export function languageLabel(code: Language): string {
  try {
    const names = new Intl.DisplayNames([code], { type: 'language' });
    const label = names.of(code);
    if (label) return label.charAt(0).toUpperCase() + label.slice(1);
  } catch {
    /* very old runtime: fall back to the code */
  }
  return code.toUpperCase();
}

/** Picker metadata, in menu order (each label in its own language). */
export const LANGUAGE_INFO: readonly LanguageInfo[] = SUPPORTED_LANGUAGES.map((code) => ({
  code,
  label: languageLabel(code),
}));

function isSupported(value: unknown): value is Language {
  return typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

/** Reads the saved preference; anything unusable falls back to English. */
export function readStoredLanguage(): Language {
  try {
    const raw = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isSupported(raw) ? raw : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

let currentLanguage: Language = readStoredLanguage();

const listeners = new Set<(language: Language) => void>();

/** Active language. */
export function getLanguage(): Language {
  return currentLanguage;
}

/** A plural record: every value is a string (`{ one, other }`). */
function isPluralRecord(node: unknown): boolean {
  return (
    typeof node === 'object' &&
    node !== null &&
    !Array.isArray(node) &&
    Object.values(node as Record<string, unknown>).every((value) => typeof value === 'string')
  );
}

/** Resolves a dotted path to a leaf in one dictionary. */
function lookup(tree: TranslationTree | undefined, key: string): TranslationLeaf | undefined {
  if (!tree) return undefined;
  let node: unknown = tree;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
    if (node === undefined) return undefined;
  }
  if (typeof node === 'string') return node;
  // Plural records are leaves too (an object of strings).
  if (isPluralRecord(node)) return node as TranslationLeaf;
  return undefined;
}

/** True in a Vite dev build (missing-key warnings only there). */
function isDev(): boolean {
  try {
    const env = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
    return env?.DEV === true;
  } catch {
    return false;
  }
}

/** Picks a plural form for `count` (falls back to `other`). */
function plural(leaf: TranslationLeaf, language: Language, count: number): string | undefined {
  if (typeof leaf === 'string') return leaf;
  try {
    const rules = new Intl.PluralRules(language);
    const form = rules.select(count) as Intl.LDMLPluralRule;
    return leaf[form] ?? leaf.other ?? leaf.one;
  } catch {
    return leaf.other ?? leaf.one;
  }
}

/** `{name}` interpolation; unknown placeholders are left untouched. */
function interpolate(template: string, params: TranslationParams | undefined): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * Translates `key`.
 *
 * Resolution order: active language -> English -> the key itself.
 * A leaf that is a plural record uses `options.count` (or `params.n`).
 */
export function t(key: string, params?: TranslationParams): string;
export function t(key: string, options?: TranslateOptions): string;
export function t(key: string, paramsOrOptions?: TranslationParams | TranslateOptions): string {
  const options: TranslateOptions =
    paramsOrOptions && typeof paramsOrOptions === 'object' && ('params' in paramsOrOptions || 'count' in paramsOrOptions)
      ? (paramsOrOptions as TranslateOptions)
      : { params: paramsOrOptions as TranslationParams | undefined };
  const params = options.params;

  const active = lookup(dictionaries[currentLanguage], key);
  let leaf = active ?? lookup(dictionaries[DEFAULT_LANGUAGE], key);

  if (leaf === undefined) {
    if (isDev()) {
      // eslint-disable-next-line no-console
      console.warn(`[i18n] missing key "${key}" (${currentLanguage})`);
    }
    return key;
  }

  const count = options.count ?? (typeof params?.n === 'number' ? (params.n as number) : undefined);
  const resolved = count !== undefined ? plural(leaf, currentLanguage, count) : leaf;
  if (resolved === undefined) {
    if (isDev()) {
      // eslint-disable-next-line no-console
      console.warn(`[i18n] missing plural form for "${key}" (${currentLanguage})`);
    }
    return key;
  }
  // A plural object without a count: show the `other` form rather than "[object Object]".
  if (typeof resolved !== 'string') return key;
  return interpolate(resolved, params);
}

/** Number formatting in the active language (`1,234.5` vs `1.234,5`). */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  try {
    return new Intl.NumberFormat(currentLanguage, options).format(value);
  } catch {
    return String(value);
  }
}

/** Seconds with one decimal + the language's short unit (`1.4 s` / `1.4 sn`). */
export function formatDuration(seconds: number): string {
  const rounded = Math.max(0, seconds);
  const text = formatNumber(Number(rounded.toFixed(1)), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return t('hud.time', { seconds: text });
}

/** Sets `<html lang>` when a DOM is available. */
function syncDocumentLanguage(language: Language): void {
  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = language;
    }
  } catch {
    /* no DOM (tests/SSR) */
  }
}

/** Applies a language: persists, syncs `<html lang>`, notifies subscribers. */
export function setLanguage(language: Language): void {
  const next = isSupported(language) ? language : DEFAULT_LANGUAGE;
  if (next === currentLanguage) {
    syncDocumentLanguage(next);
    return;
  }
  currentLanguage = next;
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
  } catch {
    /* storage unavailable: the choice still applies to this session */
  }
  syncDocumentLanguage(next);
  for (const listener of [...listeners]) {
    try {
      listener(next);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[i18n] listener failed', error);
    }
  }
}

/** Subscribes to language changes; returns an unsubscribe function. */
export function onLanguageChange(callback: (language: Language) => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

/** Test seam: drops every subscriber without touching the stored choice. */
export function resetLanguageListeners(): void {
  listeners.clear();
}

// Keep the document in sync from the first frame.
syncDocumentLanguage(currentLanguage);

export { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES };
export type { Language, LanguageInfo, TranslationParams, TranslationTree };


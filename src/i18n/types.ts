/**
 * i18n core types.
 *
 * A dictionary is a plain nested object of strings. Nesting keeps keys
 * readable (`menu.levels`, `crash.wall`) while `t()` still accepts a flat
 * dotted path.
 *
 * Adding a language = add `locales/<code>.ts` + one entry in
 * `src/i18n/index.ts`. Nothing else changes.
 */

/** Languages the game ships with today. */
export type Language = 'en' | 'tr' | 'de' | 'fr' | 'es';

/** Every language the build will ever show, in menu order. */
export const SUPPORTED_LANGUAGES: readonly Language[] = ['en', 'tr', 'de', 'fr', 'es'];

/** Default language on a fresh install (never auto-detected). */
export const DEFAULT_LANGUAGE: Language = 'en';

/** A leaf value: a template string, or plural forms for `n`. */
export type TranslationLeaf = string | Partial<Record<Intl.LDMLPluralRule, string>>;

/** Nested dictionary. */
export interface TranslationTree {
  [key: string]: TranslationLeaf | TranslationTree;
}

/** Interpolation values (`{name}`, `{n}`). */
export type TranslationParams = Record<string, string | number>;

/** `t()` result for one key. */
export interface TranslateOptions {
  /** Values interpolated into the template. */
  params?: TranslationParams;
  /**
   * Number used to pick a plural form. Defaults to `params.n` when present.
   */
  count?: number;
}

/** One entry in the language picker. */
export interface LanguageInfo {
  readonly code: Language;
  /** Name in its own language ("English", "Türkçe"). */
  readonly label: string;
}

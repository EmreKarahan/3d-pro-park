/**
 * Hardcoded-UI-text scanner (used by `scripts/check-i18n.ts` and its test).
 *
 * Two rules, both about text the player can see:
 *  1. No Turkish characters inside a string literal outside the locale files
 *     (they belong in `locales/*.ts`).
 *  2. No literal text assigned to a visible slot:
 *     `.textContent = '…'`, `.innerText = '…'`, `.title = '…'`,
 *     `.placeholder = '…'`, `setAttribute('aria-label', '…')`.
 *
 * Symbol-only literals (`'✕'`, `'‹'`, `'🔒'`) are allowed: they are icons,
 * not copy. Locale files and tests are excluded by the caller.
 */

export interface StringLiteral {
  /** Literal contents (escapes left as written). */
  value: string;
  /** 1-based line. */
  line: number;
  /** Character offset of the opening quote. */
  start: number;
  /** Character offset just past the closing quote. */
  end: number;
}

/** String literals of a TypeScript source, skipping comments. */
export function extractStringLiterals(source: string): StringLiteral[] {
  const out: StringLiteral[] = [];
  let index = 0;
  let line = 1;
  const length = source.length;

  const advance = (count: number): void => {
    for (let i = 0; i < count && index < length; i += 1) {
      if (source[index] === '\n') line += 1;
      index += 1;
    }
  };

  while (index < length) {
    const char = source[index]!;
    const next = source[index + 1];

    // Comments
    if (char === '/' && next === '/') {
      while (index < length && source[index] !== '\n') index += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      advance(2);
      while (index < length && !(source[index] === '*' && source[index + 1] === '/')) advance(1);
      advance(2);
      continue;
    }

    if (char === "'" || char === '"' || char === '`') {
      const quote = char;
      const start = index;
      const startLine = line;
      advance(1);
      let value = '';
      while (index < length) {
        const current = source[index]!;
        if (current === '\\') {
          value += source.slice(index, index + 2);
          advance(2);
          continue;
        }
        if (current === quote) {
          advance(1);
          break;
        }
        // Template placeholders are kept verbatim; they never carry UI copy
        // that this scanner needs to evaluate.
        value += current;
        advance(1);
      }
      out.push({ value, line: startLine, start, end: index });
      continue;
    }

    advance(1);
  }
  return out;
}

/** Turkish letters that must never appear in code literals. */
export const TURKISH_CHAR_PATTERN = /[çğıöşüÇĞİÖŞÜ]/;

/** A literal contains at least one letter (i.e. it is text, not an icon). */
const HAS_LETTER = /\p{L}/u;

/** Visible-slot assignment immediately before a literal. */
const VISIBLE_SLOT = /(?:\.(?:textContent|innerText|title|placeholder|ariaLabel)\s*=\s*|setAttribute\(\s*(['"])aria-label\1\s*,\s*)$/;

export interface HardcodedTextViolation {
  file: string;
  line: number;
  kind: 'turkish-literal' | 'hardcoded-text';
  snippet: string;
}

/** Drops `${...}` placeholders: they are code, not copy. */
function staticTextOf(value: string): string {
  return value.replace(/\$\{[^}]*\}/g, '');
}

/** Scans one source file. */
export function scanSource(file: string, source: string): HardcodedTextViolation[] {
  const violations: HardcodedTextViolation[] = [];
  for (const literal of extractStringLiterals(source)) {
    const before = source.slice(Math.max(0, literal.start - 48), literal.start);
    const isVisibleSlot = VISIBLE_SLOT.test(before);
    const staticText = staticTextOf(literal.value);
    const snippet = literal.value.length > 60 ? `${literal.value.slice(0, 57)}…` : literal.value;

    if (TURKISH_CHAR_PATTERN.test(staticText)) {
      violations.push({ file, line: literal.line, kind: 'turkish-literal', snippet });
      continue;
    }
    if (isVisibleSlot && HAS_LETTER.test(staticText)) {
      violations.push({ file, line: literal.line, kind: 'hardcoded-text', snippet });
    }
  }
  return violations;
}

/** Files that legitimately contain every language's copy. */
export function isExcludedFile(file: string): boolean {
  const normalized = file.replace(/\\/g, '/');
  if (!/\.(ts|tsx|html)$/.test(normalized)) return true;
  if (normalized.includes('/i18n/locales/')) return true;
  if (/\.test\.tsx?$/.test(normalized)) return true;
  // This scanner's own fixtures contain Turkish on purpose.
  if (normalized.endsWith('/i18n/scanHardcodedText.ts')) return true;
  // Build-time map generators: their `name`/`description` are authored map
  // DATA written into JSON fixtures, not UI copy rendered by the game.
  if (normalized.endsWith('/content/maps/MapGenerator.ts')) return true;
  if (normalized.endsWith('/content/maps/levelConfigs.ts')) return true;
  return false;
}

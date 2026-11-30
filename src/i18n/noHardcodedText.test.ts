import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  extractStringLiterals,
  isExcludedFile,
  scanSource,
  type HardcodedTextViolation,
} from './scanHardcodedText';
import { EN_LEVEL_NAMES, TR_LEVEL_NAMES } from './locales/levelNames';
import { setLanguage, t } from './index';

/**
 * "No hardcoded user-facing text" guard (task: extract every UI string).
 *
 * Mirrors `scripts/check-i18n.ts`: the whole `src` tree is scanned for Turkish
 * characters in literals and for literal text written into visible slots.
 * The scanner itself is tested first, so a broken scanner cannot make the real
 * check pass vacuously.
 */

const SRC_ROOT = new URL('..', import.meta.url).pathname
  .replace(/^\/([A-Za-z]:)/, '$1')
  .replace(/[\\/]$/, '');

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

describe('hardcoded-text scanner', () => {
  it('finds Turkish characters in literals', () => {
    const violations = scanSource('x.ts', `const a = 'Bariyere çarptın!';`);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.kind).toBe('turkish-literal');
  });

  it('finds literal text written into visible slots', () => {
    const cases = [
      `el.textContent = 'Hello';`,
      `el.innerText = "Level 4";`,
      `el.title = 'Tooltip';`,
      `el.placeholder = 'Search';`,
      `el.setAttribute('aria-label', 'Close menu');`,
      `el.setAttribute("aria-label", "Close menu");`,
    ];
    for (const source of cases) {
      const violations = scanSource('x.ts', source);
      expect(violations, source).toHaveLength(1);
      expect(violations[0]?.kind, source).toBe('hardcoded-text');
    }
  });

  it('ignores icons, class names, keys and comments', () => {
    const source = `
      // 'Türkçe' in a comment is fine
      /* 'ÇARPTIN' in a block comment too */
      el.textContent = '✕';
      el.className = 'park-menu__title';
      el.setAttribute('aria-label', t('menu.closeAria'));
      el.textContent = t('menu.title');
      el.textContent = '';
      el.textContent = String(42);
      const key = 'menu.tabs.levels';
    `;
    expect(scanSource('x.ts', source)).toEqual([]);
  });

  it('skips escaped quotes and template placeholders', () => {
    const literals = extractStringLiterals("const a = 'it\\'s'; const b = `x${y}z`;");
    expect(literals.map((literal) => literal.value)).toEqual(["it\\'s", 'x${y}z']);
  });

  it('reports the line number', () => {
    const violations = scanSource('x.ts', `const a = 1;\nconst b = 'Önce dur';`);
    expect(violations[0]?.line).toBe(2);
  });
});

describe('source tree is i18n-clean', () => {
  it('has no hardcoded user-facing text outside the dictionaries', () => {
    const violations: HardcodedTextViolation[] = [];
    for (const file of walk(SRC_ROOT)) {
      if (isExcludedFile(file)) continue;
      const relativePath = relative(SRC_ROOT, file).replace(/\\/g, '/');
      violations.push(...scanSource(relativePath, readFileSync(file, 'utf8')));
    }
    if (violations.length > 0) {
      // eslint-disable-next-line no-console
      console.error(violations.map((v) => `${v.file}:${v.line} "${v.snippet}"`).join('\n'));
    }
    expect(violations).toEqual([]);
  });

  it('every level and car has a name in both languages', () => {
    expect(EN_LEVEL_NAMES).toHaveLength(50);
    expect(TR_LEVEL_NAMES).toHaveLength(50);
    for (const names of [EN_LEVEL_NAMES, TR_LEVEL_NAMES]) {
      expect(names.every((name) => name.trim().length > 1)).toBe(true);
    }
    setLanguage('en');
    expect(t('level.1.name')).toBe('First Steps');
    expect(t('level.50.name')).toBe('Legend Finale');
    setLanguage('tr');
    expect(t('level.1.name')).toBe('İlk Adım');
    expect(t('level.50.name')).toBe('Efsane Final');
    setLanguage('en');
    expect(t('vehicle.sport.name')).toBe('Sport Coupe');
    setLanguage('tr');
    expect(t('vehicle.sport.name')).toBe('Spor Coupe');
    setLanguage('en');
  });
});
